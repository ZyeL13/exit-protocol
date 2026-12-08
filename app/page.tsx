"use client";

import { useState } from "react";
import { Activity, AlertTriangle, ArrowUpRight, Crosshair, Database, Fingerprint, ScanSearch, ShieldCheck, Terminal } from "lucide-react";
import type { AuthorityEvidence, InspectionReport as Report } from "@/lib/types";

const DEMO_TOKEN = "So11111111111111111111111111111111111111112";
const money = (n: number | null) => n == null ? "N/A" : n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)}M` : n >= 1_000 ? `$${(n / 1_000).toFixed(2)}K` : `$${n.toFixed(2)}`;
const short = (s: string) => s.length > 15 ? `${s.slice(0, 7)}...${s.slice(-5)}` : s;
const authorityLabel = (value: AuthorityEvidence) => value.state === "unknown" ? "N/A" : value.state.toUpperCase();

export default function Home() {
  const [address, setAddress] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function inspect() {
    if (loading) return;
    setError("");
    setReport(null);
    if (!address.trim()) { setError("Enter a Solana token mint address."); return; }
    setLoading(true);
    try {
      const response = await fetch("/api/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: address.trim() })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Inspection failed.");
      setReport(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand"><div className="brand-mark"><Crosshair size={19}/></div><div><div className="brand-name">EXIT PROTOCOL</div><div className="brand-sub">LIQUIDITY INTELLIGENCE SYSTEM</div></div></div>
        <div className="top-status"><span className="pulse"/> SYSTEM ONLINE <span className="status-divider">/</span> SOLANA</div>
      </header>

      <section className="hero">
        <div className="eyebrow"><Terminal size={14}/> FIELD CONSOLE <span>PHASE 2</span></div>
        <h1>KNOW YOUR EXIT<br/><em>BEFORE YOU ENTER.</em></h1>
        <p className="hero-copy">Liquidity inspection for Solana tokens. Evidence first. Assumptions clearly marked.</p>
      </section>

      <section className="inspect-panel">
        <div className="panel-heading"><span><ScanSearch size={16}/> NEW INVESTIGATION</span><span className="panel-index">01 / INPUT</span></div>
        <label htmlFor="mint">TOKEN MINT ADDRESS</label>
        <div className="input-row">
          <input id="mint" value={address} onChange={e => setAddress(e.target.value)} onKeyDown={e => e.key === "Enter" && inspect()} placeholder="Paste Solana token address..." spellCheck={false}/>
          <button onClick={inspect} disabled={loading}>{loading ? "SCANNING..." : "INSPECT TOKEN"} <ArrowUpRight size={15}/></button>
        </div>
        <div className="input-foot"><span>NETWORK: SOLANA MAINNET</span><button className="text-button" onClick={() => setAddress(DEMO_TOKEN)}>LOAD DEMO ADDRESS ↗</button></div>
        {error && <div className="error-line"><AlertTriangle size={14}/>{error}</div>}
      </section>

      {loading && <section className="loading-panel"><div className="scan-line"/><Activity size={17}/><span>COLLECTING ONCHAIN MARKET EVIDENCE...</span></section>}

      {report && <section className="report">
        <div className="report-head"><div><div className="eyebrow"><Fingerprint size={13}/> INVESTIGATION RESULT</div><h2>{report.token.name} <span>({report.token.symbol})</span></h2><div className="address">{short(report.token.address)}</div></div><div className={`status-chip ${report.assessment.status.toLowerCase().replaceAll(" ", "-")}`}>{report.assessment.status}</div></div>
        <div className="metrics-grid">
          <Metric label="TOKEN PRICE" value={report.token.priceUsd == null ? "N/A" : `$${report.token.priceUsd.toPrecision(5)}`}/>
          <Metric label="MARKET CAP" value={money(report.token.marketCapUsd)}/>
          <Metric label="POOLS FOUND" value={`${report.metrics.poolCount} (${report.metrics.baseTokenPoolCount} base-token)`}/>
          <Metric label="PRIMARY POOL TOTAL RESERVE" value={money(report.metrics.primaryLiquidityUsd)}/>
        </div>
        <div className="metrics-grid">
          <Metric label="TOKEN TOTAL RESERVE (ALL POOLS)" value={money(report.token.totalReserveUsd)}/>
          <Metric label="TOKEN 24H VOLUME (ALL POOLS)" value={money(report.token.totalVolume24hUsd)}/>
          <Metric label="PRIMARY POOL ROLE" value={report.metrics.primaryIsBaseTokenPool ? "BASE-TOKEN POOL" : "QUOTE-SIDE FALLBACK"}/>
          <Metric label="PRIMARY POOL 24H VOLUME" value={money(report.metrics.primaryVolume24hUsd)}/>
        </div>
        <div className="section-title"><Fingerprint size={15}/> TOKEN /INFO EVIDENCE</div>
        <p className="source-note">SOURCE: {report.tokenInfo.source} · fetched {new Date(report.tokenInfo.fetchedAt).toLocaleString()}{report.tokenInfo.holdersUpdatedAt && <> · holders updated {report.tokenInfo.holdersUpdatedAt}</>}</p>
        <div className="metrics-grid info-grid">
          <Metric label="HOLDER COUNT" value={report.tokenInfo.holderCount?.toLocaleString() ?? "N/A"}/>
          <Metric label="TOP-10 HOLDER SHARE" value={report.tokenInfo.top10HolderSharePct === null ? "N/A" : `${report.tokenInfo.top10HolderSharePct.toFixed(4)}%`}/>
          <Metric label="MINT AUTHORITY" value={authorityLabel(report.tokenInfo.mintAuthority)}/>
          <Metric label="FREEZE AUTHORITY" value={authorityLabel(report.tokenInfo.freezeAuthority)}/>
          <Metric label="GT SCORE (COINGECKO FIELD)" value={report.tokenInfo.gtScore === null ? "N/A" : `${report.tokenInfo.gtScore.toFixed(2)} / 100`}/>
          <Metric label="HONEYPOT FLAG" value={report.tokenInfo.honeypot === null ? "N/A" : report.tokenInfo.honeypot ? "TRUE" : "FALSE"}/>
        </div>
        {report.tokenInfo.limitations.length > 0 && <div className="limitations">{report.tokenInfo.limitations.map((note, i) => <p key={i}>{note}</p>)}</div>}
        <p className="source-note">GT Score is a provider field. Assessment labels and price comparisons are computed by EXIT PROTOCOL. Holder accounts can include pools, programs, and custodians.</p>

        <div className="section-title"><Activity size={15}/> EXIT SIMULATION · USDC QUOTES</div>
        <p className="source-note">SOURCE: Jupiter Swap API v2 /order, quote only. Input decimals: {report.token.decimals ?? "N/A"}{report.token.decimalsSource ? ` (CoinGecko /${report.token.decimalsSource})` : ""}. Outputs assume 1 USDC = $1.</p>
        {report.exitQuotes.map(quote => <div className="exit-card" key={quote.sellUsd}>
          <div className="exit-heading">${quote.sellUsd.toLocaleString()} SELL AT COINGECKO SPOT</div>
          <div className="exit-columns">
            <div className="exit-context">
              <h3>COINGECKO POOL CONTEXT</h3>
              <strong>{money(quote.primaryReserveUsd)} total reserve</strong>
              <p>{report.pools.find(pool => pool.isBaseTokenPool)?.name ?? report.pools[0]?.name ?? "N/A"} · {report.metrics.primaryIsBaseTokenPool ? "base-token primary" : "quote-side fallback"}</p>
              <p>Sell size / total reserve: {quote.sellToReservePct === null ? "N/A" : `${quote.sellToReservePct.toFixed(4)}%`}</p>
              <small>Both sides of one pool; this is context for size, not a routed output estimate.</small>
            </div>
            <div className="exit-output">
              <h3>JUPITER ROUTED QUOTE</h3>
              {quote.status === "available" ? <>
                <strong>{quote.outputUsdc?.toLocaleString("en-US", { minimumFractionDigits: 6, maximumFractionDigits: 6 })} USDC</strong>
                <p>Execution price: ${quote.executionPriceUsd?.toPrecision(8)} / token</p>
                <p>Impact vs spot: {quote.priceImpactVsSpotPct === null ? "N/A" : `${quote.priceImpactVsSpotPct > 0 ? "+" : ""}${quote.priceImpactVsSpotPct.toFixed(4)}%`} <small>positive = below spot; negative = above spot</small></p>
                <p>Router: {quote.router ?? "N/A"} · DEX / route: {quote.routeLabels.join(" → ") || "N/A (not supplied)"}</p>
                <small>Quoted {quote.quotedAt ? new Date(quote.quotedAt).toLocaleTimeString() : "N/A"} · provider fee: {quote.feeBps === null ? "N/A" : `${quote.feeBps} bps`}</small>
              </> : <><strong className="unavailable">UNAVAILABLE</strong><p>{quote.reason}</p></>}
            </div>
          </div>
          <p className="exit-comparison">{quote.comparison}</p>
        </div>)}
        <p className="source-note">Inputs are rounded down to whole base units. Price differences may include provider timing, route fees, and market movement. Quotes are time-sensitive indications.</p>
        <div className="section-title"><ShieldCheck size={15}/> AGENT OBSERVATIONS</div>
        <div className="observations">{report.assessment.observations.map((item, i) => <div className="observation" key={i}><span>0{i+1}</span>{item}</div>)}</div>
        <div className="section-title"><Database size={15}/> POOL EVIDENCE</div>
        <div className="table-wrap"><table><thead><tr><th>POOL / DEX</th><th>LIQUIDITY</th><th>24H VOLUME</th><th>VOL / LIQ</th></tr></thead><tbody>
          {report.pools.map((pool, i) => <tr key={pool.address || i}><td><strong>{pool.name}</strong><small>{pool.dex} · {pool.isBaseTokenPool ? "base-token" : "quote-side"} · {short(pool.address || "unknown")}</small></td><td>{money(pool.liquidityUsd)}</td><td>{money(pool.volume24hUsd)}</td><td>{pool.liquidityUsd && pool.volume24hUsd != null ? `${(pool.volume24hUsd / pool.liquidityUsd).toFixed(2)}x` : "N/A"}</td></tr>)}
        </tbody></table></div>
        {report.assessment.limitations.length > 0 && <><div className="section-title"><AlertTriangle size={15}/> DATA LIMITATIONS</div><div className="limitations">{report.assessment.limitations.map((x,i)=><p key={i}>• {x}</p>)}</div></>}
        <div className={`storage-status ${report.snapshotStorage.status}`}><Database size={13}/><span>SNAPSHOT STORAGE: {report.snapshotStorage.status.toUpperCase()} · {report.snapshotStorage.reason}</span></div>
        <div className="report-foot">SOURCE: {report.source} <span>INSPECTED: {new Date(report.inspectedAt).toLocaleString()}</span></div>
        <p className="source-note">Data by CoinGecko</p>
      </section>}

      <footer><div>EXIT PROTOCOL <span>·</span> READ-ONLY INTELLIGENCE</div><div>NO TRADE EXECUTION <span>·</span> NO PRICE GUARANTEES</div></footer>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="metric"><div>{label}</div><strong>{value}</strong></div>;
}
