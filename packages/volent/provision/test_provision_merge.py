"""provision.py must merge into a shared volary, never clobber another tenant.

Runs provision.py (as a subprocess, the way aeorank-go-live.sh does) against a
fake volary on 127.0.0.1 that answers the routes provision uses with the real
image's view shapes (money as "0.100000" strings, version/metering/status
fields) and refuses what the real PUT refuses (unknown fields, strings for
numbers), so a merge that echoes a GET view back would fail here as it would
live. The fake starts with Optoutly's prices, budgets, digest and secrets.

  python3 -I test_provision_merge.py      (standard library only; exit 1 on any FAIL)
"""
import json
import os
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
PROVISION = os.path.join(HERE, "provision.py")
FAILS = []


def check(name, cond, detail=""):
    print(("PASS: " if cond else "FAIL: ") + name + ("" if cond else "  " + str(detail)))
    if not cond:
        FAILS.append(name)


def usd_str(v):
    return "%.6f" % v


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0


class Volary:
    """State in the PUT shape (numbers); views rendered like the image's."""

    def __init__(self, tenant=True):
        self.prices = []
        self.budgets = {"volary": None, "agents": {}, "revenue": None}
        self.digest = None
        self.secrets = {}
        self.models = {}
        self.agents = {}
        self.puts = []
        if tenant:
            self.prices = [
                {"provider": "anthropic", "model": "claude-haiku-5-5", "input_usd_per_mtok": 0.1,
                 "output_usd_per_mtok": 0.5, "cache_write_usd_per_mtok": 0.125, "cache_read_usd_per_mtok": 0.01},
                {"provider": "anthropic", "model": "claude-sonnet-5-5", "input_usd_per_mtok": 2, "output_usd_per_mtok": 10}]
            self.budgets = {"volary": {"usd": 30, "period": "day"},
                            "agents": {"optoutly-remover-mail": {"usd": 4, "period": "day"},
                                       "optoutly-inbox": {"usd": 20, "period": "month"}},
                            "revenue": {"monthly_usd": 1000, "max_spend_ratio": 0.1}}
            self.digest = {"enabled": True, "time": "06:00", "url": "https://optoutly.example/api/digest",
                           "auth": {"secret": "optoutly_digest_token", "header": "Authorization", "scheme": "Bearer"}}
            self.secrets = {"optoutly_agent_token": ("x", ["optoutly.example"]),
                            "github_token": ("optoutly-github", ["api.github.com"])}
            self.agents = {"optoutly-inbox": "manifest"}

    # ---- views (what GET returns on the real image)
    def prices_view(self):
        rows = []
        for r in self.prices:
            rows.append({k: (v if k in ("provider", "model") else usd_str(v)) for k, v in r.items()})
        return {"version": len(self.puts), "metering": True, "prices": rows}

    def budgets_view(self):
        b = self.budgets
        doc = lambda x: x and {"usd": usd_str(x["usd"]), "period": x["period"]}
        rev = b["revenue"] and {"monthly_usd": usd_str(b["revenue"]["monthly_usd"]),
                                "max_spend_ratio": b["revenue"]["max_spend_ratio"],
                                "cap_usd": usd_str(b["revenue"]["monthly_usd"] * b["revenue"]["max_spend_ratio"]),
                                "period": "month"}
        return {"version": 3, "metering": True, "volary": doc(b["volary"]),
                "agents": {a: doc(x) for a, x in b["agents"].items()}, "revenue": rev,
                "status": [{"scope": "volary", "agent": None, "spent_usd": "0.000000"}]}

    def digest_view(self):
        d = self.digest
        return {"configured": d is not None, "enabled": bool(d and d["enabled"]), "time": d and d["time"],
                "timezone": "UTC", "url": d and d["url"], "auth": d and dict(d["auth"], secret_set=True),
                "next_send_at": None, "deliveries": []}

    # ---- PUT validation, as strict as LedgerConfig / Digest.validate
    def put_prices(self, doc):
        if set(doc) != {"prices"}:
            return "the body takes one field, 'prices'"
        extra = {"cache_write_usd_per_mtok", "cache_read_usd_per_mtok", "batch_input_usd_per_mtok",
                 "batch_output_usd_per_mtok", "batch_cache_write_usd_per_mtok", "batch_cache_read_usd_per_mtok"}
        seen = set()
        for i, r in enumerate(doc["prices"]):
            base = {"provider", "model", "input_usd_per_mtok", "output_usd_per_mtok"}
            if not base <= set(r) or set(r) - base - extra:
                return "prices[%d]: wrong fields %s" % (i, sorted(r))
            if not all(is_num(r[k]) for k in r if k not in ("provider", "model")):
                return "prices[%d]: a price must be a number" % i
            if (r["provider"], r["model"]) in seen:
                return "prices[%d] listed twice" % i
            seen.add((r["provider"], r["model"]))
        self.prices = doc["prices"]

    def put_budgets(self, doc):
        if set(doc) - {"volary", "agents", "revenue"}:
            return "unknown field"

        def ok(b):
            return isinstance(b, dict) and set(b) == {"usd", "period"} and is_num(b["usd"]) and b["period"] in ("day", "month")
        if "volary" in doc and not ok(doc["volary"]):
            return "volary: bad budget %r" % (doc["volary"],)
        for a, b in (doc.get("agents") or {}).items():
            if not ok(b):
                return "agents.%s: bad budget %r" % (a, b)
        r = doc.get("revenue")
        if r is not None and (set(r) != {"monthly_usd", "max_spend_ratio"} or not all(map(is_num, r.values()))):
            return "revenue: bad %r" % (r,)
        self.budgets = {"volary": doc.get("volary"), "agents": doc.get("agents") or {}, "revenue": r}

    def put_digest(self, doc):
        if set(doc) - {"enabled", "time", "url", "auth"} or not str(doc.get("url", "")).startswith("https://"):
            return "invalid digest"
        self.digest = doc


def serve(v):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def reply(self, st, body):
            raw = json.dumps(body).encode()
            self.send_response(st)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def body(self):
            n = int(self.headers.get("Content-Length") or 0)
            return self.rfile.read(n).decode()

        def do_GET(self):
            p = self.path
            if p == "/v1/system/prices":
                return self.reply(200, v.prices_view())
            if p == "/v1/system/budgets":
                return self.reply(200, v.budgets_view())
            if p == "/v1/system/digest":
                return self.reply(200, v.digest_view())
            if p.startswith("/v1/agents/"):
                name = p.split("/")[3]
                if name in v.agents:
                    return self.reply(200, {"name": name, "schedule": [{"next_fire_at": "2027-01-01T03:17:00Z"}]})
                return self.reply(404, {"code": "not_found"})
            self.reply(404, {"code": "not_found"})

        def do_DELETE(self):
            if self.path.startswith("/v1/agents/"):
                return self.reply(204 if v.agents.pop(self.path.split("/")[3], None) else 404, {})
            self.reply(404, {})

        def do_POST(self):
            if self.path == "/v1/agents":
                t = self.body()
                name = [l.split(":", 1)[1].strip() for l in t.splitlines() if l.strip().startswith("name:")][0]
                v.agents[name] = t
                return self.reply(201, {"name": name})
            self.reply(404, {})

        def do_PUT(self):
            p, raw = self.path, self.body()
            if p.startswith("/v1/secrets/"):
                d = json.loads(raw)
                v.secrets[p.split("/")[3]] = (d["value"], d["hosts"])
                return self.reply(200, {"result": "stored"})
            if p.startswith("/v1/system/models/"):
                v.models[p.split("/")[4]] = json.loads(raw)
                return self.reply(200, {})
            fn = {"/v1/system/prices": v.put_prices, "/v1/system/budgets": v.put_budgets,
                  "/v1/system/digest": v.put_digest}.get(p)
            if not fn:
                return self.reply(404, {})
            if not self.headers.get("Idempotency-Key"):
                return self.reply(400, {"code": "invalid_request", "detail": "Idempotency-Key required"})
            why = fn(json.loads(raw))
            v.puts.append(p)
            if why:
                return self.reply(422, {"code": "invalid", "detail": why})
            self.reply(200, {})

    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def run_provision(v, tmp):
    srv = serve(v)
    try:
        sec = os.path.join(tmp, "s")
        os.makedirs(sec, exist_ok=True)
        for name in ("agent", "digest", "github", "anthropic"):
            with open(os.path.join(sec, name), "w") as f:
                f.write("fake-%s-value\n" % name)
        tok = os.path.join(tmp, "tok")
        with open(tok, "w") as f:
            f.write("fake-volary-token")
        sites = os.path.join(tmp, "sites.json")
        with open(sites, "w") as f:
            json.dump([{"url": "https://aeorank.dev", "repo": "vinpatel/aeorank", "base": "main", "root": ""}], f)
        r = subprocess.run([sys.executable, "-I", PROVISION, "provision", "--volary",
                            "http://127.0.0.1:%d" % srv.server_address[1], "--token-file", tok, "--secrets-dir", sec,
                            "--agents-dir", os.path.join(HERE, "agents"), "--sites-json", sites],
                           capture_output=True, text=True, timeout=60)
        return r.returncode, r.stdout + r.stderr
    finally:
        srv.shutdown()


def main():
    with tempfile.TemporaryDirectory() as tmp:
        print("== shared volary: Optoutly is already there")
        v = Volary(tenant=True)
        rc, out = run_provision(v, tmp)
        check("provision exits 0 on a shared volary", rc == 0, out[-800:])
        keys = {(r["provider"], r["model"]): r for r in v.prices}
        check("Optoutly's sonnet price kept", ("anthropic", "claude-sonnet-5-5") in keys, sorted(keys))
        hk = keys.get(("anthropic", "claude-haiku-5-5"), {})
        check("existing haiku row kept with its cache columns", hk.get("cache_write_usd_per_mtok") == 0.125, hk)
        check("AEOrank's openai_compatible haiku row added", ("openai_compatible", "claude-haiku-5-5") in keys, sorted(keys))
        check("prices are numbers, never view strings", all(isinstance(x, (int, float)) for r in v.prices
                                                             for k, x in r.items() if k not in ("provider", "model")), v.prices)
        b = v.budgets
        check("volary cap not overwritten (30/day stays)", b["volary"] == {"usd": 30, "period": "day"}, b["volary"])
        check("Optoutly agent budgets kept", b["agents"].get("optoutly-remover-mail") == {"usd": 4, "period": "day"}
              and b["agents"].get("optoutly-inbox") == {"usd": 20, "period": "month"}, b["agents"])
        check("AEOrank agent budgets set", b["agents"].get("aeorank-scan") == {"usd": 1, "period": "day"}
              and b["agents"].get("aeorank-fix") == {"usd": 1, "period": "day"}, b["agents"])
        check("revenue cap kept", b["revenue"] == {"monthly_usd": 1000, "max_spend_ratio": 0.1}, b["revenue"])
        check("Optoutly's digest left alone", v.digest["url"] == "https://optoutly.example/api/digest", v.digest)
        check("provision says the digest was not changed", "Digest: NOT changed" in out, out[-400:])
        check("Optoutly's github_token not overwritten", v.secrets["github_token"][0] == "optoutly-github", v.secrets.get("github_token"))
        check("AEOrank secrets are aeorank_-prefixed", {"aeorank_volent_token", "aeorank_digest_token",
                                                         "aeorank_github_token"} <= set(v.secrets), sorted(v.secrets))
        check("Optoutly's agent untouched", v.agents.get("optoutly-inbox") == "manifest", sorted(v.agents))
        check("AEOrank agents created", {"aeorank-scan", "aeorank-fix"} <= set(v.agents), sorted(v.agents))
        check("no secret value printed", "fake-" not in out, out)

        print("== again: idempotent")
        before = (json.dumps(v.prices, sort_keys=True), json.dumps(v.budgets, sort_keys=True), json.dumps(v.digest))
        rc, out = run_provision(v, tmp)
        check("second provision exits 0", rc == 0, out[-800:])
        after = (json.dumps(v.prices, sort_keys=True), json.dumps(v.budgets, sort_keys=True), json.dumps(v.digest))
        check("second provision changes nothing", before == after, (before, after))

        print("== AEOrank's own volary: nothing there yet")
        v = Volary(tenant=False)
        rc, out = run_provision(v, tmp)
        check("provision exits 0 on an empty volary", rc == 0, out[-800:])
        check("both haiku rows added", {(r["provider"], r["model"]) for r in v.prices}
              == {("anthropic", "claude-haiku-5-5"), ("openai_compatible", "claude-haiku-5-5")}, v.prices)
        check("volary cap set to 5/day when none", v.budgets["volary"] == {"usd": 5, "period": "day"}, v.budgets)
        check("digest set to AEOrank", (v.digest or {}).get("url") == "https://app.aeorank.dev/api/volent/v1/digest", v.digest)

        print("== an AEOrank digest already there is refreshed, not skipped")
        rc, out = run_provision(v, tmp)
        check("re-run keeps AEOrank's digest", (v.digest or {}).get("url", "").startswith("https://app.aeorank.dev/")
              and "NOT changed" not in out, out[-400:])

    print("%s (%d failed)" % ("ALL PASS" if not FAILS else "FAILED", len(FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
