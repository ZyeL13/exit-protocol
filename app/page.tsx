"use client";

import { useEffect, useState } from "react";
import { Activity, AlertTriangle, ArrowUpRight, Crosshair, Database, Fingerprint, Radar, ScanSearch, ShieldCheck, Terminal } from "lucide-react";
import { spotDifference } from "@/lib/presentation";
import type { AuthorityEvidence, CheckResult, InspectionReport, SnapshotComparison, SnapshotPoint, WatchAlert, WatchList } from "@/lib/types";

const DEMO_TOKEN = "So11111111111111111111111111111111111111112";
const money = (n: number | null) => n == null ? "N/A" : `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const short = (s: string) => s.length > 18 ? `${s.slice(0, 8)}…${s.slice(-6)}` : s;
const time = (s: string | null) => s ? new Date(s).toLocaleString() : "Not checked yet";
const authorityLabel = (value: AuthorityEvidence) => value.state === "unknown" ? "UNKNOWN" : value.state.toUpperCase();
const steps = ["INSPECT", "STRESS TEST", "ASSESSMENT", "MONITOR", "ALERT"];

async function api<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed. Retry shortly.");
  return data as T;
}

export default function Home() {
  const [address, setAddress] = useState("");
  const [watchAddress, setWatchAddress] = useState("");
  const [report, setReport] = useState<InspectionReport | null>(null);
  const [watch, setWatch] = useState<WatchList | null>(null);
  const [loading, setLoading] = useState(false);
  const [watchBusy, setWatchBusy] = useState(false);
  const [watchLoading, setWatchLoading] = useState(true);
  const [error, setError] = useState("");
  const [watchError, setWatchError] = useState("");
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [watchMessage, setWatchMessage] = useState("");

  async function refreshWatch() {
    try { setWatch(await api<WatchList>("/api/watch")); setWatchError(""); }
    catch (error) { setWatchError(error instanceof Error ? error.message : "Watchlist unavailable."); }
    finally { setWatchLoading(false); }
  }
  useEffect(() => { void refreshWatch(); }, []);

  async function inspect() {
    if (loading) return;
    setError("");
    if (!address.trim()) { setError("Enter a Solana token mint address."); return; }
    setLoading(true);
    setReport(null);
    try {
      setReport(await api<InspectionReport>("/api/inspect", { address: address.trim() }));
      // History is refreshed explicitly in MONITOR; inspecting costs one request.
    } catch (error) { setError(error instanceof Error ? error.message : "Inspection failed."); }
    finally { setLoading(false); }
  }
  async function addWatch(mint: string) {
    if (watchBusy) return;
    setWatchBusy(true); setWatchError(""); setWatchMessage("");
    try {
      await api("/api/watch", { address: mint.trim() });
      setWatchAddress(""); setWatchMessage("Mint saved. Check now to establish or compare its observation.");
      await refreshWatch();
    } catch (error) { setWatchError(error instanceof Error ? error.message : "Could not save mint."); }
    finally { setWatchBusy(false); }
  }
  async function checkNow() {
    if (watchBusy || loading) return;
    setWatchBusy(true); setWatchError(""); setWatchMessage(""); setCheck(null);
    try {
      const result = await api<CheckResult>("/api/watch/check", {});
      setCheck(result); setWatchMessage(result.notice);
      await refreshWatch();
    } catch (error) { setWatchError(error instanceof Error ? error.message : "Check failed."); }
    finally { setWatchBusy(false); }
  }

  const primary = report?.pools.find(pool => pool.isBaseTokenPool) ?? report?.pools[0];
  const matchingComparison = watch?.tokens.find(token => token.mint === report?.token.address)?.comparison;
  const comparison = matchingComparison?.current.inspectedAt === report?.inspectedAt ? matchingComparison : null;

  return <main className="shell">
    <header className="topbar">
      <a className="brand" href="#inspect"><div className="brand-mark"><Crosshair size={20}/></div><div><div className="brand-name">EXIT PROTOCOL</div><div className="brand-sub">FORENSIC TERMINAL / SOLANA</div></div></a>
      <div className="top-status">READ ONLY <span>/</span> MAINNET EVIDENCE</div>
    </header>
    <section className="hero">
      <div className="eyebrow"><Terminal size={14}/> INVESTIGATE THE EXIT</div>
      <h1>KNOW YOUR EXIT<br/><em>BEFORE YOU ENTER.</em></h1>
      <p className="hero-copy">Inspect the liquidity. Test an exit. Watch what changes.<br/>A trail of evidence for the moment a token becomes harder to leave.</p>
    </section>
    <nav className="flow-nav" aria-label="Investigation steps">{steps.map((step, i) => <a key={step} href={`#${step.toLowerCase().replace(" ", "-")}`}><span>0{i + 1}</span>{step}</a>)}</nav>

    <section id="inspect" className="investigation-section">
      <Step number="01" title="INSPECT" detail="OPEN THE CASE" icon={<ScanSearch size={17}/>}/>
      <div className="inspect-panel">
        <form onSubmit={event => { event.preventDefault(); void inspect(); }}>
          <label htmlFor="mint">SOLANA TOKEN MINT</label>
          <div className="input-row"><input id="mint" value={address} onChange={event => setAddress(event.target.value)} placeholder="Paste a token mint address…" spellCheck={false} maxLength={44} required/><button disabled={loading || watchBusy}>{loading ? "INSPECTING…" : "INSPECT TOKEN"}<ArrowUpRight size={15}/></button></div>
        </form>
        <div className="input-foot"><span>POOLS · HOLDERS · AUTHORITY · MARKET CONDITION</span><button className="text-button" onClick={() => setAddress(DEMO_TOKEN)}>LOAD wSOL ↗</button></div>
        {error && <p className="error-line" role="alert"><AlertTriangle size={14}/>{error}</p>}
        {loading && <div className="loading-panel" role="status"><Activity size={16}/><span>GATHERING EVIDENCE AND QUOTES · UP TO 9 SECONDS</span></div>}
      </div>
      {report && <div className="report evidence-dossier">
        <div className="report-head"><div><div className="eyebrow"><Fingerprint size={13}/> TOKEN DOSSIER</div><h3>{report.token.name.slice(0, 100)} <span>{report.token.symbol.slice(0, 100)}</span></h3><p className="address">{report.token.address}</p></div><span className="timestamp">{report.cache.hit ? "CACHED OBSERVATION" : "NEW OBSERVATION"}<br/>{time(report.inspectedAt)}</span></div>
        <div className="reserve-focus"><div><span className="field-label">PRIMARY POOL TOTAL RESERVE · BOTH SIDES</span><strong>{money(report.metrics.primaryLiquidityUsd)}</strong><p>{primary?.name ?? "No pool returned"} · {primary?.dex ?? "N/A"}</p><small>{report.metrics.primaryIsBaseTokenPool ? "Largest returned base-token pool" : "Quote-side fallback"}. Reserve is context; a Jupiter route determines the quoted output.</small></div><dl className="compact-facts"><Fact label="CoinGecko spot" value={report.token.priceUsd === null ? "N/A" : `$${report.token.priceUsd.toPrecision(6)}`}/><Fact label="24h primary volume" value={money(report.metrics.primaryVolume24hUsd)}/><Fact label="Turnover" value={report.metrics.volumeToLiquidity === null ? "N/A" : `${report.metrics.volumeToLiquidity.toFixed(2)}×`}/><Fact label="Returned pools" value={`${report.metrics.poolCount} · ${report.metrics.baseTokenPoolCount} base-token`}/></dl></div>
        <div className="subheading"><Database size={14}/> LIQUIDITY BY POOL</div>
        <div className="pool-ledger">{report.pools.length ? report.pools.slice(0, 6).map((pool, i) => <div className="pool-row" key={pool.address || i}><div><strong>{pool.name}</strong><small>{pool.dex} · {pool.address === primary?.address ? "PRIMARY REFERENCE" : pool.isBaseTokenPool ? "base-token" : "quote-side"}</small></div><div className="reserve-track" aria-hidden="true"><span style={{ width: `${pool.liquidityUsd !== null && (report.pools[0]?.liquidityUsd ?? 0) > 0 ? Math.min(100, Math.max(0, pool.liquidityUsd / report.pools[0].liquidityUsd! * 100)) : 0}%` }}/></div><span>{money(pool.liquidityUsd)}</span></div>) : <Empty text="Pool evidence is unavailable."/>}</div>
        <p className="source-note">Bar lengths show relative reported reserves among returned pools. They do not combine into executable depth.</p>
        <div className="subheading"><Fingerprint size={14}/> HOLDERS & AUTHORITY</div>
        <dl className="evidence-facts"><Fact label="Holder count" value={report.tokenInfo.holderCount?.toLocaleString() ?? "N/A"}/><Fact label="Top-10 holder share" value={report.tokenInfo.top10HolderSharePct === null ? "N/A" : `${report.tokenInfo.top10HolderSharePct.toFixed(2)}%`}/><Fact label="Mint authority" value={authorityLabel(report.tokenInfo.mintAuthority)}/><Fact label="Freeze authority" value={authorityLabel(report.tokenInfo.freezeAuthority)}/><Fact label="Honeypot flag" value={report.tokenInfo.honeypot === null ? "UNKNOWN" : report.tokenInfo.honeypot ? "TRUE" : "FALSE"}/></dl>
        <p className="source-note">CoinGecko /info · {time(report.tokenInfo.fetchedAt)}{report.tokenInfo.holdersUpdatedAt ? ` · holder update ${report.tokenInfo.holdersUpdatedAt}` : ""}. Holder accounts may include pools, custodians, and programs.</p>
        <details><summary>Full pool ledger & provider evidence</summary><p className="source-note">Provider GT Score: {report.tokenInfo.gtScore === null ? "N/A" : `${report.tokenInfo.gtScore.toFixed(2)} / 100`} (CoinGecko field). No EXIT PROTOCOL risk score is calculated. Market cap: {money(report.token.marketCapUsd)}. All-pool total reserve: {money(report.token.totalReserveUsd)}.</p><div className="table-wrap"><table><thead><tr><th>POOL / DEX</th><th>RESERVE · BOTH SIDES</th><th>24H VOLUME</th></tr></thead><tbody>{report.pools.map((pool, i) => <tr key={pool.address || i}><td>{pool.name}<small>{pool.dex} · {short(pool.address)}</small></td><td>{money(pool.liquidityUsd)}</td><td>{money(pool.volume24hUsd)}</td></tr>)}</tbody></table></div>{report.tokenInfo.limitations.map((note, i) => <p className="source-note" key={i}>{note}</p>)}</details>
        <p className={`storage-status ${report.snapshotStorage.status}`}>SNAPSHOT: {report.snapshotStorage.status.toUpperCase()} · {report.snapshotStorage.reason}</p>
      </div>}
    </section>

    <section id="stress-test" className="investigation-section">
      <Step number="02" title="STRESS TEST" detail="CAN THE EXIT BE QUOTED?" icon={<Activity size={17}/>}/>
      <p className="section-intro">Three hypothetical exits. Actual Jupiter quotes into USDC, sized from CoinGecko spot.</p>
      {report ? <><div className="quote-grid">{report.exitQuotes.map(quote => <article className="quote-panel" key={quote.sellUsd}><div className="quote-size">${quote.sellUsd.toLocaleString()}<span>HYPOTHETICAL EXIT</span></div><div className={`quote-state ${quote.status}`}>{quote.status.toUpperCase()}</div>{quote.status === "available" ? <><strong className="quote-output">{quote.outputUsdc?.toLocaleString("en-US", { maximumFractionDigits: 4 })}<small> USDC</small></strong><div className="quote-difference"><span>Difference vs CoinGecko spot</span><strong>{spotDifference(quote.priceImpactVsSpotPct)}</strong></div><p className="source-note">Implied execution: ${quote.executionPriceUsd?.toPrecision(7)} / token.<br/>Router: {quote.router ?? "N/A"} · {quote.routeLabels.join(" → ") || "route labels not supplied"}</p></> : <p className="quote-reason">{quote.reason}</p>}<p className="source-note">Sell / both-sides reserve: {quote.sellToReservePct === null ? "N/A" : `${quote.sellToReservePct.toFixed(3)}%`}<br/>Quote time: {quote.quotedAt ? new Date(quote.quotedAt).toLocaleTimeString() : "N/A"} · fee: {quote.feeBps === null ? "N/A" : `${quote.feeBps} bps`}</p><details><summary>Quote evidence</summary><p className="source-note">{quote.comparison}</p><p className="source-note">Input base units: {quote.inputAmountRaw ?? "N/A"} · decimals: {report.token.decimals ?? "N/A"}</p></details></article>)}</div><p className="source-note">Jupiter Swap API v2 /order · quote only · 1 USDC = $1 assumed. An above-spot quote can reflect fees, timing, or routing. It is not a guaranteed premium. No swap is executed.</p></> : <Empty text="Inspect a mint to request $100 / $1,000 / $10,000 exit quotes."/>}
    </section>

    <section id="assessment" className="investigation-section">
      <Step number="03" title="ASSESSMENT" detail="FOLLOW THE EVIDENCE" icon={<ShieldCheck size={17}/>}/>
      {report ? <article className={`assessment-panel ${report.assessment.status === "ELEVATED ATTENTION" ? "attention" : ""}`}><Status value={report.assessment.status}/><h3 className="assessment-headline">{comparison?.alerts[0]?.headline ?? report.assessment.headline}</h3><div className="assessment-columns"><div><h4>Evidence detected</h4><ul>{[...report.assessment.evidenceDetected, ...(comparison?.alerts.flatMap(alert => alert.evidence) ?? [])].map((item, i) => <li key={i}>{item}</li>)}</ul></div><div className="interpretation"><h4>Interpretation</h4><p>{comparison?.alerts[0]?.interpretation ?? report.assessment.interpretation}</p><small>Transparent, uncalibrated heuristics. OBSERVE is a point-in-time label, not a sellability guarantee.</small></div></div><details><summary>Assessment rules, observations & limitations</summary><p className="source-note">Attention: reserve &lt; $10,000; turnover &gt; 5× with reserve &lt; $100,000 or ≤2 returned pools; live mint/freeze authority; positive honeypot flag. No pools or missing primary reserve → INSUFFICIENT DATA.</p>{report.assessment.observations.map((item, i) => <p className="source-note" key={`o${i}`}>{item}</p>)}<div className="limitations">{report.assessment.limitations.map((item, i) => <p key={i}>{item}</p>)}</div></details><button className="secondary-button" disabled={watchBusy} onClick={() => void addWatch(report.token.address)}>WATCH THIS MINT <Radar size={14}/></button></article> : <Empty text="A status appears with its reasons after inspection. No risk score is invented."/>}
    </section>

    <section id="monitor" className="investigation-section">
      <Step number="04" title="MONITOR" detail="KEEP A COMPARABLE HISTORY" icon={<Radar size={17}/>}/>
      <div className="monitor-panel"><div className="monitor-head"><div><h3>WATCHLIST</h3><p className="source-note">Shared risk monitor · {watch?.tokens.length ?? 0} / {watch?.limit ?? 2} mints</p></div><div className="monitor-actions"><button className="text-button" onClick={() => void refreshWatch()} disabled={watchBusy}>REFRESH HISTORY</button><button className="secondary-button" onClick={() => void checkNow()} disabled={watchBusy || loading || !watch?.tokens.length}>{watchBusy ? "WORKING…" : "Check now"}<Activity size={14}/></button></div></div>
        <form onSubmit={event => { event.preventDefault(); void addWatch(watchAddress); }}><label htmlFor="watch-mint">ADD MINT TO WATCH</label><div className="input-row"><input id="watch-mint" value={watchAddress} onChange={event => setWatchAddress(event.target.value)} placeholder="Solana mint address…" maxLength={44} spellCheck={false} required/><button disabled={watchBusy || (watch?.tokens.length ?? 0) >= 2}>ADD TO WATCHLIST</button></div></form>
        {watchError && <p className="error-line" role="alert"><AlertTriangle size={14}/>{watchError}</p>}
        {watchMessage && <p className="operation-note" role="status">{watchMessage}</p>}
        {check?.results.filter(result => result.outcome === "failed").map(result => <p className="error-line" role="alert" key={result.mint}>{short(result.mint)} · {result.error}</p>)}
        {watchLoading ? <Empty text="Reading watch history…"/> : !watch?.tokens.length && <Empty text="Save a mint, then Check now. The first observation establishes a baseline."/>}
        {watch?.tokens.map(token => <article className="watch-item" key={token.mint}><div className="watch-item-head"><div><strong>{(token.latest?.symbol ?? "UNINSPECTED MINT").slice(0, 100)}</strong><span className="address">{token.mint}</span></div><div>{token.latest && <Status value={token.latest.status}/>}<a className={`alert-badge ${token.alertCount ? "has-alerts" : ""}`} href="#alert">{token.alertCount ? `${token.alertCount} ALERT${token.alertCount === 1 ? "" : "S"}` : "NO ALERTS"}</a></div></div><p className="source-note">Last check: {time(token.lastCheckedAt)} · Latest observation: {time(token.latest?.inspectedAt ?? null)}</p>{token.comparison ? <><p className="change-label">{token.comparison.reserveChangePct === null ? token.comparison.previous && !token.comparison.samePool ? "PRIMARY POOL CHANGED · RESERVES NOT COMPARED" : "BASELINE / COMPARABLE RESERVE DATA NEEDED" : `PRIMARY RESERVE ${token.comparison.reserveChangePct > 0 ? "+" : ""}${token.comparison.reserveChangePct.toFixed(1)}% VS PREVIOUS`}</p><Comparison previous={token.comparison.previous} current={token.comparison.current}/></> : <p className="source-note">No stored observation. Check now to gather the baseline.</p>}</article>)}
        <p className="source-note">{watch?.notice ?? "Checks cover up to two mints and the $1,000 route. Snapshots are never fabricated."}</p><p className="source-note">60-second shared check gate and mint cache. A cached response is the same observation, not a new history point. Daily production schedule: 00:00–00:59 UTC on Hobby; deployment and schema setup must be verified.</p>
      </div>
    </section>

    <section id="alert" className="investigation-section">
      <Step number="05" title="ALERT" detail="WHEN THE EXIT GETS WORSE" icon={<AlertTriangle size={17}/>}/>
      <p className="section-intro">Reserve loss, a changed condition, or a route that can no longer be quoted. Price movement alone never fires an alert.</p>
      <div className="rules-strip">RULES: SAME-POOL RESERVE DOWN ≥25% · OBSERVE → ELEVATED ATTENTION · PREVIOUS PRIMARY POOL ABSENT · $1,000 QUOTE AVAILABLE → UNAVAILABLE</div>
      {watch?.alerts.length ? watch.alerts.map(alert => <AlertCard alert={alert} key={alert.id}/>) : <Empty text={watchError ? "Alert history is unavailable. Restore monitoring storage and refresh." : "No alert recorded. A baseline and a later deterioration are required; unchanged data creates no alert."}/>}
      <p className="source-note">Alerts are recorded here after a successful check. No email, push notification, or continuous background polling. Pool absence means absent from the provider's first page; quote failure may be a provider outage.</p>
    </section>

    <footer><div>EXIT PROTOCOL · READ-ONLY EVIDENCE<br/>Data by CoinGecko · quotes by Jupiter</div><div>10 request units / minute / IP · inspect 1, check 2<br/>Rate limit, cold-request guard & mint cache are per instance; resets and extra instances weaken them.</div></footer>
  </main>;
}

function Step({ number, title, detail, icon }: { number: string; title: string; detail: string; icon: React.ReactNode }) {
  return <div className="step-heading"><div><span className="step-number">{number}</span>{icon}<h2>{title}</h2></div><span>{detail}</span></div>;
}
function Fact({ label, value }: { label: string; value: string }) { return <div><dt>{label}</dt><dd>{value}</dd></div>; }
function Status({ value }: { value: string }) { return <span className={`status-chip ${value.toLowerCase().replaceAll(" ", "-")}`}>{value}</span>; }
function Empty({ text }: { text: string }) { return <div className="empty-state">{text}</div>; }
function Comparison({ previous, current }: { previous: SnapshotPoint | null; current: SnapshotPoint }) {
  const rows = [
    ["OBSERVED", previous ? time(previous.inspectedAt) : "No prior observation", time(current.inspectedAt)],
    ["RESERVE · BOTH SIDES", previous ? money(previous.primaryReserveUsd) : "—", money(current.primaryReserveUsd)],
    ["PRIMARY POOL", previous?.primaryPool ? short(previous.primaryPool) : "—", current.primaryPool ? short(current.primaryPool) : "Not returned"],
    ["CONDITION", previous?.status ?? "—", current.status],
    ["JUPITER $1,000", previous?.quote1000.toUpperCase() ?? "—", current.quote1000.toUpperCase()]
  ];
  return <div className="comparison-wrap"><table className="comparison-table"><thead><tr><th>EVIDENCE</th><th>PREVIOUS</th><th>CURRENT</th></tr></thead><tbody>{rows.map(([label, before, after]) => <tr key={label}><th scope="row">{label}</th><td>{before}</td><td>{after}</td></tr>)}</tbody></table></div>;
}
function AlertCard({ alert }: { alert: WatchAlert }) {
  return <article className="alert-card"><div className="alert-meta"><span>ELEVATED ATTENTION · CHANGE DETECTED</span><span>{time(alert.createdAt)}</span></div><h3>{alert.headline}</h3><p className="address">{alert.current.symbol.slice(0, 100)} · {alert.mint}</p><h4>Evidence detected</h4><ul>{alert.evidence.map((item, i) => <li key={i}>{item}</li>)}</ul><Comparison previous={alert.previous} current={alert.current}/><div className="interpretation"><h4>Interpretation</h4><p>{alert.interpretation}</p></div><small className="source-note">RULE: {alert.rule} · An alert describes a change; the current point-in-time status remains visible in the comparison.</small></article>;
}
