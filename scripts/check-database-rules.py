"""Exercise database.rules.json on the RTDB emulator as different users.

Start the emulators first (npm run emulators), then: python3 scripts/check-database-rules.py
"""
import base64
import json
import os
import time
import urllib.parse
import urllib.request

DB_PORT = os.environ.get("EMULATOR_DB_PORT", "9000")
AUTH_PORT = os.environ.get("EMULATOR_AUTH_PORT", "9099")
BASE = f"http://127.0.0.1:{DB_PORT}"
NS = "demo-smashmatch-default-rtdb"
S = "sessions/sRULES"
TS = {".sv": "timestamp"}


_tokens = {}


def token(uid):
    """A real anonymous sign-in from the Auth emulator, one per test user."""
    if uid not in _tokens:
        req = urllib.request.Request(f"http://127.0.0.1:{AUTH_PORT}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key",
                                     data=b'{"returnSecureToken":true}', headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req) as r:
            d = json.load(r)
        _tokens[uid] = (d["idToken"], d["localId"])
    return _tokens[uid]


def uid_of(name):
    return token(name)[1]


def call(method, path, uid=None, body=None):
    q = {"ns": NS}
    if uid:
        q["auth"] = token(uid)[0]
    url = f"{BASE}/{path}.json?{urllib.parse.urlencode(q)}"
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, method=method)
    if not uid:
        req.add_header("Authorization", "Bearer owner")  # emulator admin
    try:
        with urllib.request.urlopen(req) as r:
            return "ok"
    except urllib.error.HTTPError as e:
        return "denied" if e.code in (401, 403) else f"http {e.code}"


results = []
session_tries = 0


def attempt(name, count, guess, tries=None):
    """One PIN try as the app sends it: this user's try and the session's
    counter in a single write. `tries` overrides the counter value."""
    global session_tries
    n = session_tries + 1 if tries is None else tries
    got = call("PATCH", S, name, {f"attempts/{uid_of(name)}": {"count": count, "at": TS, "guess": guess}, "tries": {"count": n, "at": TS}})
    if got == "ok":
        session_tries = n
    return got


def check(label, got, want):
    results.append((label, got, want, "PASS" if got == want else "FAIL"))


call("DELETE", S)  # admin: clean slate
check("owner registers", call("PUT", f"{S}/ownerUid", "owner", uid_of("owner")), "ok")
check("owner sets PIN 111111", call("PUT", f"{S}/pin", "owner", "111111"), "ok")
check("owner writes session data", call("PUT", f"{S}/data", "owner", {"rev": 1}), "ok")
check("u counts try 1 (wrong guess)", attempt("u", 1, "000000"), "ok")
check("u can't clear tries without a claim", call("DELETE", f"{S}/attempts/{uid_of('u')}", "u"), "denied")
check("u's wrong claim is refused", call("PUT", f"{S}/editorClaims/{uid_of('u')}", "u", "000000"), "denied")
check("u counts try 2 (right guess)", attempt("u", 2, "111111"), "ok")
check("u claims with the right PIN", call("PUT", f"{S}/editorClaims/{uid_of('u')}", "u", "111111"), "ok")
check("v can't clear u's tries", call("DELETE", f"{S}/attempts/{uid_of('u')}", "v"), "denied")
check("u clears its own tries while its claim matches", call("DELETE", f"{S}/attempts/{uid_of('u')}", "u"), "ok")
check("u can't fake a lower count afterwards", attempt("u", 0, "x"), "denied")
check("u counts try 1 again", attempt("u", 1, "999999"), "ok")
check("owner changes PIN to 222222", call("PUT", f"{S}/pin", "owner", "222222"), "ok")
check("after the PIN change u can't clear tries (claim is stale)", call("DELETE", f"{S}/attempts/{uid_of('u')}", "u"), "denied")
check("u's data write is refused with the stale claim", call("PUT", f"{S}/data", "u", {"rev": 99}), "denied")
check("u counts try 2 with the new PIN", attempt("u", 2, "222222"), "ok")
check("u re-claims with the new PIN", call("PUT", f"{S}/editorClaims/{uid_of('u')}", "u", "222222"), "ok")
check("u clears its tries again", call("DELETE", f"{S}/attempts/{uid_of('u')}", "u"), "ok")

# The session-wide counter: every try bumps it, nobody can reset or skip it.
check("a try that doesn't bump the session counter is refused", call("PUT", f"{S}/attempts/{uid_of('w0')}", "w0", {"count": 1, "at": TS, "guess": "000000"}), "denied")
check("the counter can't be bumped without a try", call("PUT", f"{S}/tries", "w0", {"count": session_tries + 1, "at": TS}), "denied")
check("the counter can't be reset to 1 inside the window", attempt("w0", 1, "000000", tries=1), "denied")
check("the counter can't be deleted", call("DELETE", f"{S}/tries", "w0"), "denied")
check("anyone signed in can read the counter", call("GET", f"{S}/tries", "w0"), "ok")
# fill the session up to 20 tries with fresh devices, 5 each at most
k = 0
while session_tries < 20:
    who = f"w{k // 5 + 1}"
    got = attempt(who, k % 5 + 1, "000000")
    if got != "ok":
        check(f"try {session_tries + 1} of 20 ({who})", got, "ok")
        break
    k += 1
check("session reached 20 tries", session_tries, 20)
check("a 21st try from a brand-new device is refused", attempt("fresh", 1, "222222"), "denied")
check("an umpire already in keeps saving while the session is locked", call("PUT", f"{S}/data", "u", {"rev": 100}), "ok")

# Live points: the running score of a match, kept apart from the session copy. Anyone may read; only those who may save
# the night may write, and only whole numbers 0-99 with no extra fields.
L = f"{S}/live/m1798000000000"
pts = {"s1": 12, "s2": 9, "by": "phone1", "at": TS}
check("the owner sends live points", call("PUT", L, "owner", pts), "ok")
check("an umpire with a current claim sends live points", call("PUT", L, "u", {**pts, "s1": 13}), "ok")
check("someone who only watches can't send live points", call("PUT", L, "viewer", {**pts, "s1": 14}), "denied")
check("anyone signed in can read live points", call("GET", f"{S}/live", "viewer"), "ok")
check("points must be whole numbers", call("PUT", L, "owner", {**pts, "s1": 1.5}), "denied")
check("points can't be negative", call("PUT", L, "owner", {**pts, "s2": -1}), "denied")
check("points can't pass 99", call("PUT", L, "owner", {**pts, "s1": 100}), "denied")
check("points can't be text", call("PUT", L, "owner", {**pts, "s1": "12"}), "denied")
check("an entry can't carry extra fields", call("PUT", L, "owner", {**pts, "note": "hi"}), "denied")
check("an entry needs all its fields", call("PUT", L, "owner", {"s1": 1, "s2": 2}), "denied")
check("the time can't be made up", call("PUT", L, "owner", {**pts, "at": 5}), "denied")
check("the match id can't be odd", call("PUT", f"{S}/live/bad.id", "owner", pts), "denied")
check("the owner removes an entry", call("DELETE", L, "owner"), "ok")
check("someone who only watches can't remove an entry", call("DELETE", L, "viewer"), "denied")
call("PUT", L, "owner", pts)
check("owner changes PIN to 333333", call("PUT", f"{S}/pin", "owner", "333333"), "ok")
check("after the PIN change a stale umpire can't send live points", call("PUT", L, "u", {**pts, "s1": 15}), "denied")
call("DELETE", S)

for r in results:
    print(f"{r[3]}  {r[0]}: got {r[1]}, want {r[2]}")
print("ALL PASS" if all(r[3] == "PASS" for r in results) else "SOME FAILED")
