"""Provision the AEOrank volary, run one scan, or decide held PR calls.

Called by ../aeorank-go-live.sh; standard library only. Every secret is read
from a file in --secrets-dir (mode 600, deleted by the caller), never argv,
and never printed: only fingerprints (first 6 hex of sha256) are shown.

  provision  vault secrets, model config aeorank-haiku, prices, budgets,
             digest, and the two agents (aeorank-scan, aeorank-fix)

A volary can be shared (Optoutly's dell mode puts its agents beside AEOrank's).
Prices, budgets and the digest are one volary-wide document each, and a PUT
replaces the whole document, so provision MERGES: it reads the current
document and changes only AEOrank's own entries.
  prices   adds a row for AEOrank's model only when that provider+model has
           none; another tenant's rows (and an existing row for the same
           model, with its cache/batch columns) are kept as they are
  budgets  sets aeorank-scan and aeorank-fix only; other agents' budgets and
           the revenue cap are kept; the volary cap is set only when there is
           none (never lowered or raised over another tenant)
  digest   one destination per volary: set only when none is configured or it
           already points at AEOrank; another tenant's digest is left alone
  vault    every name AEOrank writes is aeorank_-prefixed, so it cannot
           overwrite another tenant's secret
  agents   only aeorank-scan and aeorank-fix are deleted and recreated
test_provision_merge.py pins all of this against a fake shared volary.
  scan       trigger aeorank-scan once, wait, print the agent's answer and
             AEOrank's recorded scores
  approvals  show each call the fix agent is holding and ask a person
"""
import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ap = argparse.ArgumentParser()
ap.add_argument("cmd", choices=["provision", "scan", "approvals"])
ap.add_argument("--volary", required=True)
ap.add_argument("--token-file", required=True)
ap.add_argument("--secrets-dir")
ap.add_argument("--agents-dir")
ap.add_argument("--api-host", default="app.aeorank.dev")
ap.add_argument("--github-host", default="api.github.com")
ap.add_argument("--sites-json")
ap.add_argument("--aeorank-url", default="https://app.aeorank.dev")
ap.add_argument("--model", default="claude-haiku-5-5")
ap.add_argument("--cron-scan", default="17 14 * * *")
ap.add_argument("--cron-fix", default="47 14 * * *")
ap.add_argument("--digest-time", default="15:50")
# Test only: route the model and both services to a local TLS rig.
ap.add_argument("--rig-ca")
ap.add_argument("--rig-addr")
ap.add_argument("--rig-model-host")
ap.add_argument("--scan-timeout", type=int, default=900)
A = ap.parse_args() if __name__ == "__main__" else None  # importable by the test

HAIKU = (0.10, 0.50)  # USD per MTok in / out, Anthropic list price for Haiku 5.5
AGENTS = ["aeorank-scan", "aeorank-fix"]
AGENT_BUDGET = {"usd": 1, "period": "day"}
VOLARY_BUDGET = {"usd": 5, "period": "day"}
SECRETS = [("aeorank_volent_token", "agent", "api"),
           ("aeorank_digest_token", "digest", "api"),
           ("aeorank_github_token", "github", "github")]


def fail(msg):
    print("FAILED: " + msg, file=sys.stderr)
    sys.exit(1)


def secret(name):
    with open(os.path.join(A.secrets_dir, name)) as f:
        return f.read().strip()


def fp(v):
    return hashlib.sha256(v.encode()).hexdigest()[:6]


def api(method, path, body=None, ctype="application/json", base=None, token=None, idem=True):
    tok = token if token is not None else open(A.token_file).read().strip()
    data = None
    if body is not None:
        data = body.encode() if isinstance(body, str) else json.dumps(body).encode()
    req = urllib.request.Request((base or A.volary) + path, data=data, method=method)
    req.add_header("Authorization", "Bearer " + tok)
    req.add_header("User-Agent", "aeorank-go-live/1")
    if data is not None:
        req.add_header("Content-Type", ctype)
    if idem and method not in ("GET", "HEAD", "DELETE"):
        req.add_header("Idempotency-Key", "golive-%d-%s" % (time.time_ns(), os.urandom(4).hex()))
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            raw = r.read()
            st = r.status
    except urllib.error.HTTPError as e:
        raw, st = e.read(), e.code
    except urllib.error.URLError as e:
        return 0, {"error": str(e.reason)}
    try:
        return st, json.loads(raw or b"{}")
    except ValueError:
        return st, {"raw": raw[:300].decode("utf-8", "replace")}


def must(res, what, ok=(200, 201, 204)):
    st, body = res
    if st not in ok:
        fail("%s: HTTP %s %s" % (what, st, json.dumps(body)[:400]))
    return body


def sites():
    return json.load(open(A.sites_json))


def site_urls():
    return [s["url"] for s in sites()]


# ---------------------------------------------------------------- merging
def num(v):
    """A GET view's money string ("0.100000") back to the JSON number a PUT takes."""
    if isinstance(v, str):
        f = float(v)
        return int(f) if f == int(f) else f
    return v


def merge_prices(current, mine):
    """Rows to PUT: every current row kept as is (as numbers), plus each of mine
    whose provider+model has no row yet. Returns (rows, added, kept)."""
    rows = [{k: (v if k in ("provider", "model") else num(v)) for k, v in r.items()} for r in current]
    have = {(r["provider"], r["model"]) for r in rows}
    added, kept = [], []
    for r in mine:
        key = (r["provider"], r["model"])
        label = "%s/%s" % key
        if key in have:
            kept.append(label)
        else:
            rows.append(dict(r))
            have.add(key)
            added.append(label)
    return rows, added, kept


def merge_budgets(view, agents, volary_cap):
    """The budget document to PUT from a GET view: other agents and the revenue
    cap kept, these agents set, the volary cap set only when there is none.
    The view-only fields (version, metering, status, revenue cap_usd/period)
    are dropped, because the PUT refuses unknown fields."""
    doc = {}
    v = view.get("volary")
    if v:
        doc["volary"] = {"usd": num(v["usd"]), "period": v["period"]}
        note = "kept at $%s/%s (already set)" % (v["usd"], v["period"])
    else:
        doc["volary"] = dict(volary_cap)
        note = "set to $%s/%s (none was set)" % (volary_cap["usd"], volary_cap["period"])
    doc["agents"] = {a: {"usd": num(b["usd"]), "period": b["period"]}
                     for a, b in (view.get("agents") or {}).items() if b}
    for a, b in agents.items():
        doc["agents"][a] = dict(b)
    r = view.get("revenue")
    if r:
        doc["revenue"] = {"monthly_usd": num(r["monthly_usd"]), "max_spend_ratio": num(r["max_spend_ratio"])}
    return doc, note


# ---------------------------------------------------------------- provision
def provision():
    test = bool(A.rig_ca)
    print("== Vault: three secrets, each bound to the one host it may be sent to")
    for name, file, which in SECRETS:
        host = A.api_host if which == "api" else A.github_host
        v = secret(file)
        host = host.split(":")[0]  # a vault binding is a bare DNS name; the port is the URL's business
        must(api("PUT", "/v1/secrets/" + name, {"value": v, "hosts": [host]}, idem=False), "secret " + name)
        print("  %-22s -> %s (fingerprint %s)" % (name, host, fp(v)))

    print("== Model configuration aeorank-haiku")
    key = secret("anthropic")
    prod_doc = {"provider": "anthropic", "api_key": key, "model": A.model}
    must(api("PUT", "/v1/system/models/aeorank-haiku", prod_doc), "model aeorank-haiku (anthropic)")
    if test:
        # The production document above was accepted as is. Now point the same
        # name at the rig's scripted model so the test spends nothing and
        # reaches no real provider. The key typed in is reused as the rig key.
        names = [A.rig_model_host.split(":")[0], A.api_host.split(":")[0], A.github_host.split(":")[0]]
        doc = {"provider": "openai_compatible", "host": A.rig_model_host, "base_path": "/v1",
               "api_key": key, "model": A.model, "ca_pem": open(A.rig_ca).read(),
               "host_entries": {n: A.rig_addr for n in names}}
        must(api("PUT", "/v1/system/models/aeorank-haiku", doc), "model aeorank-haiku (test rig)")
        print("  TEST: anthropic document accepted, then pointed at the scripted test model")
    else:
        print("  anthropic / %s, key fingerprint %s" % (A.model, fp(key)))

    st, cur = api("GET", "/v1/system/prices")
    if st != 200:
        fail("read prices before merging: HTTP %s %s" % (st, json.dumps(cur)[:300]))
    mine = [{"provider": p, "model": A.model, "input_usd_per_mtok": HAIKU[0], "output_usd_per_mtok": HAIKU[1]}
            for p in ("anthropic", "openai_compatible")]
    rows, added, kept = merge_prices(cur.get("prices") or [], mine)
    must(api("PUT", "/v1/system/prices", {"prices": rows}), "prices")
    print("== Prices: added %s; kept %d existing row(s)%s" % (", ".join(added) or "none",
          len(rows) - len(added), (" (already priced: %s)" % ", ".join(kept)) if kept else ""))

    st, cur = api("GET", "/v1/system/budgets")
    if st != 200:
        fail("read budgets before merging: HTTP %s %s" % (st, json.dumps(cur)[:300]))
    doc, cap_note = merge_budgets(cur, {a: AGENT_BUDGET for a in AGENTS}, VOLARY_BUDGET)
    must(api("PUT", "/v1/system/budgets", doc), "budgets")
    others = sorted(a for a in doc.get("agents", {}) if a not in AGENTS)
    print("== Budgets: $1/day per AEOrank agent; volary cap %s; other agents kept: %s"
          % (cap_note, ", ".join(others) or "none"))

    ours = "https://%s/api/volent/v1/digest" % A.api_host
    st, cur = api("GET", "/v1/system/digest")
    if st != 200:
        fail("read digest before merging: HTTP %s %s" % (st, json.dumps(cur)[:300]))
    if cur.get("configured") and cur.get("url") and cur.get("url") != ours:
        print("== Digest: NOT changed: this volary's one daily digest already goes to %s (another tenant)." % cur["url"])
        print("   AEOrank's digest needs its own volary; everything else is provisioned.")
    else:
        must(api("PUT", "/v1/system/digest", {
            "enabled": True, "time": A.digest_time, "url": ours,
            "auth": {"secret": "aeorank_digest_token", "header": "Authorization", "scheme": "Bearer"}}), "digest")
        print("== Digest daily %s UTC to %s" % (A.digest_time, ours))

    print("== Agents (the AEOrank manifest)")
    cron = {"aeorank-scan": A.cron_scan, "aeorank-fix": A.cron_fix}
    urls = site_urls()
    for name in AGENTS:
        t = open(os.path.join(A.agents_dir, name + ".agent.yaml")).read()
        t = (t.replace("{{API_HOST}}", A.api_host).replace("{{GITHUB_HOST}}", A.github_host)
              .replace("{{CRON}}", cron[name]).replace("{{SITES}}", json.dumps(urls))
              .replace("{{SITE_LIST}}", " ".join(urls)))
        if "{{" in t:
            fail("unfilled placeholder in %s" % name)
        api("DELETE", "/v1/agents/" + name)
        must(api("POST", "/v1/agents", t, ctype="application/yaml"), "agent " + name)
        st, d = api("GET", "/v1/agents/" + name)
        nxt = ((d.get("schedule") or [{}])[0] or {}).get("next_fire_at")
        print("  %-13s cron %-12s next %s" % (name, cron[name], nxt))
    print("  sites: " + ", ".join("%s -> %s (%s, %s)" % (s["url"], s["repo"], s["base"], s["root"] or "/") for s in sites()))


# ---------------------------------------------------------------- scan
def scan():
    st, before = api("GET", "/v1/agents/aeorank-scan")
    if st != 200:
        fail("aeorank-scan is not on the volary (HTTP %s): run provisioning first" % st)
    prev = (before.get("loop") or {}).get("run")
    t0 = time.time()
    must(api("POST", "/v1/agents/aeorank-scan/trigger", {"input": "Scan these sites: " + " ".join(site_urls())}),
         "trigger aeorank-scan", ok=(200, 201, 202))
    print("== Scan triggered; AEOrank scans each site (a large site takes a few minutes)")
    d = {}
    while time.time() - t0 < A.scan_timeout:
        time.sleep(5)
        st, d = api("GET", "/v1/agents/aeorank-scan")
        lp = d.get("loop") or {}
        if lp.get("run") and lp.get("run") != prev and lp.get("outcome") is not None:
            break
    else:
        fail("no finished run after %d s; see GET /v1/agents/aeorank-scan" % A.scan_timeout)
    lp = d.get("loop") or {}
    print("  run %s outcome %s in %.0f s" % (lp.get("run"), lp.get("outcome"), time.time() - t0))
    answer = lp.get("output")
    if answer:
        print("  agent's answer:\n    " + str(answer).replace("\n", "\n    "))
    tok = secret("agent")
    st, body = api("GET", "/api/volent/v1/scans?limit=20", base=A.aeorank_url, token=tok)
    if st != 200:
        fail("AEOrank scan history: HTTP %s %s" % (st, json.dumps(body)[:300]))
    rows = [s for s in body.get("scans", []) if s.get("at", "") >= time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(t0 - 5))]
    print("== Scores recorded by AEOrank for this run")
    if not rows:
        fail("AEOrank recorded no scan for this run")
    for s in rows:
        print("  %-24s %3s/100  %-2s  %4s pages  %s" % (s["site"], s["score"], s["grade"], s.get("pagesScanned", "?"), s["at"]))
    if lp.get("outcome") != "done":
        fail("the scan run ended with outcome %s" % lp.get("outcome"))


# ---------------------------------------------------------------- approvals
def approvals():
    repos = {s["repo"] for s in sites()} if A.sites_json else set()
    st, d = api("GET", "/v1/agents/aeorank-fix")
    if st != 200:
        fail("aeorank-fix is not on the volary (HTTP %s)" % st)
    apv = d.get("approval") or {}
    if not apv.get("id") or d.get("status") != "waiting_approval":
        print("Nothing is waiting for you. (The fix agent runs daily at its cron time and holds two calls:")
        print("creating the branch, then opening the PR. A held call times out with the run after 1 hour.)")
        return
    try:
        art = json.loads(apv.get("artifact") or "{}")
    except ValueError:
        art = {}
    args = art.get("arguments") or {}
    print("aeorank-fix is waiting on: %s" % apv.get("required_for"))
    print(json.dumps(args, indent=2)[:3000])
    target = "%s/%s" % (args.get("owner"), args.get("repo"))
    if repos and target not in repos:
        print("NOTE: %s is not one of the configured site repos (%s)." % (target, ", ".join(sorted(repos))))
    ans = input("Approve this call? [y/N] ").strip().lower()
    decision = "approved" if ans in ("y", "yes") else "rejected"
    must(api("POST", "/v1/approvals/" + urllib.parse.quote(apv["id"], safe=""),
             {"decision": decision, "artifact_sha256": apv["artifact_sha256"]}), "decision")
    if decision == "approved" and apv.get("required_for") == "tool:github_create_branch":
        print("Approved. The agent now asks to open the PR: run this again to decide it.")
    elif decision == "approved":
        print("Approved. The PR opens now.")
    else:
        print("Rejected. Nothing is opened; AEOrank drafts again on a later day.")


if __name__ == "__main__":
    {"provision": provision, "scan": scan, "approvals": approvals}[A.cmd]()
