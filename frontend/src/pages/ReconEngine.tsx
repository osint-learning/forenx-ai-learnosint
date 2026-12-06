import React, { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Radar, Search, Send, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";

import { GlassCard } from "../components/ui/GlassCard";
import { GlowButton } from "../components/ui/GlowButton";
import { Badge } from "../components/ui/Badge";

import { OsintService } from "../services/api";

export const ReconEngine: React.FC = () => {
  const navigate = useNavigate();
  const [targetInput, setTargetInput] = useState("");
  const [scannedTarget, setScannedTarget] = useState("");

  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<any>(null);

  const [showAllRobotsRules, setShowAllRobotsRules] = useState(false);
  const [techCategoryFilter, setTechCategoryFilter] = useState("All");
  const [techStatusFilter, setTechStatusFilter] = useState("All");
  const [techSearchFilter, setTechSearchFilter] = useState("");
  const [expandedTechKeys, setExpandedTechKeys] = useState<Record<string, boolean>>({});
  const [showTechStackGraph, setShowTechStackGraph] = useState(true);
  const robotsDisallow = Array.isArray(scanResult?.robots?.disallow)
  ? scanResult.robots.disallow
  : [];

  const [isSendingToInvestigate, setIsSendingToInvestigate] = useState(false);
  const [investigateStatus, setInvestigateStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const scanIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const scanTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearScanTimers = () => {
    if (scanIntervalRef.current) {
      clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
    if (scanTimeoutRef.current) {
      clearTimeout(scanTimeoutRef.current);
      scanTimeoutRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearScanTimers();
  }, []);

  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();

    const currentTarget = targetInput.trim();
    if (!currentTarget) return;

    clearScanTimers();

    try {
      setIsScanning(true);
      setScanError(null);
      setInvestigateStatus(null);

      const result = await OsintService.executeReconScan(currentTarget);
      setScanResult(result);
      setScannedTarget(currentTarget);
      setIsScanning(false);
    } catch (err: any) {
      clearScanTimers();
      console.error(err);
      setScanError(err.message || "Recon scan failed.");
      setIsScanning(false);
    }
  };

  const handleSendToInvestigate = async () => {
    if (!scanResult || !scannedTarget) return;

    try {
      setIsSendingToInvestigate(true);
      setInvestigateStatus(null);

      const res = await OsintService.sendToInvestigation(scannedTarget, scanResult);
      const createdId = res?.data?._id || res?.data?.id || res?._id;

      setInvestigateStatus({
        type: "success",
        message: "Recon result sent to Investigation successfully. Opening workspace...",
      });

      if (createdId) {
        setTimeout(() => {
          navigate(`/investigations/${createdId}`);
        }, 500);
      }
    } catch (err: any) {
      setInvestigateStatus({
        type: "error",
        message: err.message || "Failed to send Recon result to Investigation.",
      });
    } finally {
      setIsSendingToInvestigate(false);
    }
  };

  return (
    <div className="space-y-8">

      {/* HEADER */}

      <div className="border-b border-[#00ff99]/20 pb-6">

        <h1 className="text-3xl font-bold text-white flex items-center gap-3">

          <Radar className="text-[#00ff99]" />

          Recon Engine

        </h1>

        <p className="text-slate-400 mt-2">

          Perform automated OSINT reconnaissance using the integrated backend
          scanning engine.

        </p>

      </div>

      {/* SEARCH */}

      <GlassCard glow="emerald" className="p-6">

        <form
          onSubmit={handleScan}
          className="flex gap-4 items-center"
        >

          <div className="relative flex-1">

            <Search
              size={18}
              className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
            />

            <input
              className="w-full bg-black/70 border border-[#00ff99]/30 rounded-xl pl-12 pr-4 py-3 text-white"
              placeholder="google.com"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
            />

          </div>

          <GlowButton
            type="submit"
            variant="primary"
            disabled={isScanning}
          >
            {isScanning ? "Scanning..." : "Start Scan"}
          </GlowButton>

        </form>

      </GlassCard>

      {scanError && (
        <div className="bg-red-950/60 border border-red-500/40 rounded-xl p-4 flex items-center gap-3 text-sm font-mono text-red-200">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{scanError}</span>
        </div>
      )}

      {isScanning && (
        <GlassCard glow="cyan" className="p-8 text-center space-y-8">

          <div className="relative w-44 h-44 mx-auto flex items-center justify-center">

            {/* Outer Pulse Ring */}
            <div className="absolute inset-0 rounded-full border border-[#00ff99]/20 animate-ping" />

            {/* Middle Ring */}
            <div className="absolute inset-4 rounded-full border border-[#00ff99]/40 animate-pulse" />

            {/* Inner Ring */}
            <div className="absolute inset-10 rounded-full border border-[#7efeff]/40" />

            {/* Rotating Sweep */}
            <div className="absolute w-full h-full rounded-full overflow-hidden">

              <div
                className="absolute left-1/2 top-1/2 w-1/2 h-[2px]
                origin-left
                bg-gradient-to-r from-[#00ff99] to-transparent
                animate-spin"
                style={{
                  animationDuration: "2s"
                }}
              />

            </div>

            {/* Radar Icon */}
            <Radar
              size={70}
              className="text-[#00ff99] animate-pulse z-10"
            />

          </div>

          <div>

            <h3 className="text-xl font-bold text-[#00ff99] font-mono">
              EXECUTING RECON SCAN
            </h3>

            <p className="text-[#7efeff] mt-2 font-mono text-sm">
              Collecting intelligence from multiple sources...
            </p>

          </div>

          <div className="max-w-lg mx-auto">
            <div className="h-2 rounded-full bg-black/60 border border-[#00ff99]/20 overflow-hidden">
              <div className="h-full w-1/2 bg-gradient-to-r from-[#00ff99] via-[#7efeff] to-[#00ff99] animate-pulse" />
            </div>
            <div className="mt-3 text-[#00ff99] font-mono text-xs flex items-center justify-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Running live DNS, SSL, Headers, Technology, Metadata, robots.txt & WHOIS checks...
            </div>
          </div>

        </GlassCard>
      )}

      {/* RESULTS */}

      {scanResult && (

      <div className="space-y-6">

      {/* Reconnaissance Summary & Module Execution Status */}
      {scanResult.scanMeta?.moduleStatus && (
        <GlassCard glow="cyan" className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-mono text-[#7efeff] uppercase tracking-wider font-semibold">
              Reconnaissance Summary ({scanResult.scanMeta.totalDuration} ms)
            </span>
            {scanResult.domain?.dnsAnalysis?.data?.emailSecurity && (
              <span className="text-xs font-mono text-slate-300">
                SPF: {scanResult.domain?.dnsAnalysis.data.emailSecurity.spf ? scanResult.domain?.dnsAnalysis.data.emailSecurity.spf.policy : "Missing"} | DMARC: {scanResult.domain?.dnsAnalysis.data.emailSecurity.dmarc ? `p=${scanResult.domain?.dnsAnalysis.data.emailSecurity.dmarc.policy}` : "Missing"}
              </span>
            )}
          </div>

          {scanResult.scanMeta.summary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-center font-mono text-xs">
              <div className="rounded-lg bg-black/40 border border-white/10 py-2 px-1">
                <div className="text-white font-bold text-sm">{scanResult.scanMeta.summary.totalModules}</div>
                <div className="text-slate-400 text-[11px]">Modules</div>
              </div>
              <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 py-2 px-1">
                <div className="text-emerald-400 font-bold text-sm">{scanResult.scanMeta.summary.successfulModules}</div>
                <div className="text-slate-400 text-[11px]">Successful</div>
              </div>
              <div className="rounded-lg bg-cyan-500/10 border border-cyan-500/20 py-2 px-1">
                <div className="text-cyan-300 font-bold text-sm">{scanResult.scanMeta.summary.partialModules}</div>
                <div className="text-slate-400 text-[11px]">Partial</div>
              </div>
              <div className="rounded-lg bg-red-500/10 border border-red-500/20 py-2 px-1">
                <div className="text-red-400 font-bold text-sm">{scanResult.scanMeta.summary.failedModules}</div>
                <div className="text-slate-400 text-[11px]">Failed</div>
              </div>
              <div className="rounded-lg bg-black/40 border border-white/10 py-2 px-1">
                <div className="text-white font-bold text-sm">{scanResult.scanMeta.summary.totalFindings}</div>
                <div className="text-slate-400 text-[11px]">Findings</div>
              </div>
              <div className="rounded-lg bg-red-500/10 border border-red-500/20 py-2 px-1">
                <div className="text-red-400 font-bold text-sm">{scanResult.scanMeta.summary.severityCounts?.high ?? 0}</div>
                <div className="text-slate-400 text-[11px]">High</div>
              </div>
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/20 py-2 px-1">
                <div className="text-amber-300 font-bold text-sm">{scanResult.scanMeta.summary.severityCounts?.medium ?? 0}</div>
                <div className="text-slate-400 text-[11px]">Medium</div>
              </div>
              <div className="rounded-lg bg-cyan-500/10 border border-cyan-500/20 py-2 px-1">
                <div className="text-cyan-300 font-bold text-sm">{scanResult.scanMeta.summary.severityCounts?.low ?? 0}</div>
                <div className="text-slate-400 text-[11px]">Low</div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {scanResult.scanMeta.moduleStatus.map((m: any) => (
              <Badge key={m.key} variant={m.outcome === "success" ? "emerald" : m.outcome === "partial" ? "cyan" : "warning"}>
                {m.name}: {m.status || (m.success ? "OK" : "Failed")} ({m.duration}ms)
              </Badge>
            ))}
          </div>
        </GlassCard>
      )}

      {scanResult.comparison && (
        <GlassCard glow="emerald" className="p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-mono text-[#00ff99] uppercase tracking-wider">
              Scan Comparison vs Previous ({new Date(scanResult.comparison.previousScannedAt).toLocaleString()})
            </span>
            <Badge variant={scanResult.comparison.hasChanges ? "warning" : "emerald"}>
              {scanResult.comparison.hasChanges ? "Changes Detected" : "No Changes"}
            </Badge>
          </div>
          {scanResult.comparison.hasChanges && (
            <div className="text-xs font-mono text-slate-300 space-y-1">
              {scanResult.comparison.technologies?.added?.length > 0 && (
                <p>+ New Technologies: {scanResult.comparison.technologies.added.join(", ")}</p>
              )}
              {scanResult.comparison.headers?.length > 0 && (
                <p>~ Header Changes: {scanResult.comparison.headers.map((h: any) => `${h.header} (${h.before} -> ${h.after})`).join(", ")}</p>
              )}
              {scanResult.comparison.ssl?.changed && <p>~ SSL Certificate changed</p>}
              {scanResult.comparison.findings?.newFindings?.length > 0 && (
                <p>+ New Findings: {scanResult.comparison.findings.newFindings.join(", ")}</p>
              )}
              {scanResult.comparison.findings?.resolvedFindings?.length > 0 && (
                <p>- Resolved Findings: {scanResult.comparison.findings.resolvedFindings.join(", ")}</p>
              )}
              {scanResult.comparison.normalWebsiteChanges?.length > 0 && (
                <p className="text-slate-400">Normal Changes: {scanResult.comparison.normalWebsiteChanges.join(" | ")}</p>
              )}
            </div>
          )}
        </GlassCard>
      )}

      {Array.isArray(scanResult.correlations) && scanResult.correlations.length > 0 && (
        <GlassCard glow="cyan" className="p-4">
          <details>
            <summary className="cursor-pointer text-xs font-mono text-[#7efeff] uppercase tracking-wider flex items-center justify-between">
              <span>Cross-Module Intelligence Correlations ({scanResult.correlations.length})</span>
              <span className="text-[11px] text-slate-400">Click to expand</span>
            </summary>
            <div className="mt-3 space-y-2">
              {scanResult.correlations.map((c: any) => (
                <div key={c.id} className="rounded-lg bg-black/30 border border-white/10 p-3 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-white font-semibold">{c.title}</span>
                    <Badge variant="emerald">{c.confidence}</Badge>
                  </div>
                  <p className="text-slate-400 font-mono break-all">Evidence: {c.evidence}</p>
                  <p className="text-slate-300">{c.relevance} Next: {c.nextStep}</p>
                </div>
              ))}
            </div>
          </details>
        </GlassCard>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

      {/* ================= DOMAIN INFORMATION ================= */}

      <GlassCard glow="emerald" className="p-6">

        <div className="flex items-center justify-between mb-6">

          <h2 className="text-xl font-bold text-[#00ff99]">
            🌐 Domain Information
          </h2>

          <Badge
            variant={
              scanResult.domain?.status === "Resolved"
                ? "emerald"
                : scanResult.domain?.status === "Partial"
                  ? "cyan"
                  : "warning"
            }
          >
            {scanResult.domain?.status || (scanResult.domain?.ipAddresses?.length ? "Resolved" : "Failed")}
          </Badge>

        </div>

        <div className="space-y-5">

          {/* Domain */}

          <div className="flex justify-between border-b border-white/10 pb-2">

            <span className="text-slate-400">
              Domain
            </span>

            <span className="text-white font-semibold">
              {targetInput}
            </span>

          </div>

          {/* IP */}

          <div className="flex justify-between border-b border-white/10 pb-2 gap-2">
            <span className="text-slate-400">IPv4 / IPv6</span>
            <span className="text-[#00ff99] font-mono text-xs text-right break-all">
              {(scanResult.domain?.ipv4?.length ? `v4: ${scanResult.domain?.ipv4.join(", ")}` : "")}
              {scanResult.domain?.ipv4?.length && scanResult.domain?.ipv6?.length ? " | " : ""}
              {(scanResult.domain?.ipv6?.length ? `v6: ${scanResult.domain?.ipv6.join(", ")}` : "")}
              {!scanResult.domain?.ipv4?.length && !scanResult.domain?.ipv6?.length
                ? (scanResult.domain?.ipAddresses?.join(", ") || "N/A")
                : ""}
            </span>
          </div>

          {scanResult.domain?.dnsAnalysis?.data && (
            <details className="border-t border-white/10 pt-3">
              <summary className="cursor-pointer text-xs font-mono text-[#00ff99]">
                Expand DNS Relationship Graph & SPF/DMARC Details
              </summary>
              <div className="mt-3 space-y-2 text-xs font-mono">
                <div className="text-slate-300">
                  SPF: <span className="text-white">{scanResult.domain?.dnsAnalysis.data.emailSecurity?.spf?.policy || "Missing"}</span>
                  {scanResult.domain?.dnsAnalysis.data.emailSecurity?.spf?.estimatedLookups !== undefined && (
                    <span className="text-slate-400"> ({scanResult.domain?.dnsAnalysis.data.emailSecurity.spf.estimatedLookups}/10 lookups)</span>
                  )}
                </div>
                <div className="text-slate-300">
                  DMARC: <span className="text-white">{scanResult.domain?.dnsAnalysis.data.emailSecurity?.dmarc ? `p=${scanResult.domain?.dnsAnalysis.data.emailSecurity.dmarc.policy}` : "Missing"}</span>
                </div>
                {scanResult.domain?.relationshipGraph?.edges?.length > 0 && (
                  <div className="bg-black/40 rounded p-2 border border-white/5 space-y-1 max-h-40 overflow-y-auto">
                    {scanResult.domain?.relationshipGraph.edges.map((e: any, i: number) => (
                      <div key={i} className="text-slate-300 break-all">
                        {e.from.replace(/^domain:/, "")} <span className="text-[#00ff99]">--[{e.label}]--&gt;</span> {e.to.replace(/^[a-z0-9]+:/, "")}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>
          )}

          {/* Name Servers */}

          <div>

            <span className="text-slate-400">
              Name Servers
            </span>

            <div className="mt-3 flex flex-wrap gap-2">

              {scanResult.domain?.nameServers?.length > 0 ? (

                scanResult.domain?.nameServers.map(
                  (server: string, index: number) => (

                    <Badge
                      key={index}
                      variant="cyan"
                    >
                      {server}
                    </Badge>

                  )
                )

              ) : (

                <span className="text-slate-500">
                  Not Available
                </span>

              )}

            </div>

          </div>

        </div>

      </GlassCard>
      {/* ================= WEBSITE INFORMATION ================= */}

      <GlassCard glow="cyan" className="p-6">

        <div className="flex items-center justify-between mb-6">

          <h2 className="text-xl font-bold text-[#7efeff]">
            🌍 Website Information
          </h2>

          <Badge
            variant={
              scanResult.website?.status === "Online" || (scanResult.website?.success && scanResult.website?.statusCode)
                ? "emerald"
                : "warning"
            }
          >
            {scanResult.website?.status || (scanResult.website?.error ? "Unreachable" : "Online")}
          </Badge>

        </div>

        {scanResult.website?.error && (
          <div className="mb-4 rounded-lg bg-red-950/50 border border-red-500/30 p-3 text-xs font-mono text-red-200">
            Website check failed: {scanResult.website?.error}
          </div>
        )}

        <div className="space-y-5">

          <div className="flex justify-between border-b border-white/10 pb-2">
            <span className="text-slate-400">URL</span>
            <span className="text-white break-all text-right">
              {scanResult.website?.url || "N/A"}
            </span>
          </div>

          <div className="flex justify-between border-b border-white/10 pb-2">
            <span className="text-slate-400">Final URL</span>
            <span className="text-white break-all text-right">
              {scanResult.website?.finalUrl || "N/A"}
            </span>
          </div>

          <div className="flex justify-between border-b border-white/10 pb-2">
            <span className="text-slate-400">Status Code</span>

            <Badge
              variant={
                scanResult.website?.statusCode === 200
                  ? "emerald"
                  : "warning"
              }
            >
              {scanResult.website?.statusCode || "Unknown"}
            </Badge>

          </div>

          <div className="flex justify-between border-b border-white/10 pb-2">
            <span className="text-slate-400">Response Time</span>

            <span className="text-[#00ff99] font-semibold">
              {scanResult.website?.responseTime || "--"} ms
            </span>

          </div>

          <div className="flex justify-between border-b border-white/10 pb-2">
            <span className="text-slate-400">Server</span>

            <span className="text-white">
              {scanResult.website?.server || "Unknown"}
            </span>

          </div>

          <div className="flex justify-between border-b border-white/10 pb-2">
            <span className="text-slate-400">Powered By</span>

            <span className="text-white">
              {scanResult.website?.poweredBy || "Unknown"}
            </span>

          </div>

          <div className="flex justify-between border-b border-white/10 pb-2">
            <span className="text-slate-400">Content Type</span>

            <span className="text-white text-right text-xs">
              {scanResult.website?.contentType || "Unknown"}
            </span>
          </div>

          {(scanResult.website?.redirectChain?.length > 0 || scanResult.website?.cookies?.length > 0 || scanResult.website?.usefulHeaders) && (
            <details className="border-t border-white/10 pt-3">
              <summary className="cursor-pointer text-xs font-mono text-[#7efeff]">
                Expand Redirects ({scanResult.website?.redirectChain?.length || 0}), Headers & Cookies ({scanResult.website?.cookies?.length || 0})
              </summary>
              <div className="mt-3 space-y-3 text-xs font-mono">
                {scanResult.website?.redirectChain?.length > 0 && (
                  <div className="bg-black/40 p-2.5 rounded border border-white/5 space-y-1">
                    <div className="text-slate-400">Redirect Chain:</div>
                    {scanResult.website?.redirectChain.map((hop: any, idx: number) => (
                      <div key={idx} className="text-slate-200 break-all">
                        [{hop.status}] {hop.from} -&gt; {hop.to}
                      </div>
                    ))}
                  </div>
                )}
                {scanResult.website?.cookies?.length > 0 && (
                  <div className="bg-black/40 p-2.5 rounded border border-white/5 space-y-1.5">
                    <div className="text-slate-400">Set-Cookie Attributes (values redacted):</div>
                    {scanResult.website?.cookies.map((c: any, idx: number) => (
                      <div key={idx} className="text-slate-200">
                        <span className="text-white font-semibold">{c.name}</span>:{" "}
                        {c.missingAttributes?.length > 0 ? (
                          <span className="text-amber-300">Missing {c.missingAttributes.join(", ")}</span>
                        ) : (
                          <span className="text-emerald-400">Secure, HttpOnly, SameSite OK</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>
          )}

        </div>

      </GlassCard>


        {/* ================= SSL CERTIFICATE ================= */}

        <GlassCard glow="emerald" className="p-6">

          <div className="flex items-center justify-between mb-6">

            <h2 className="text-xl font-bold text-[#00ff99]">
              🔒 SSL Certificate
            </h2>

            <Badge
              variant={
                scanResult.ssl?.valid && !scanResult.ssl?.expired
                  ? "emerald"
                  : "warning"
              }
            >
              {scanResult.ssl?.error
                ? "Unavailable"
                : scanResult.ssl?.expired
                  ? "Expired"
                  : scanResult.ssl?.valid
                    ? "Valid"
                    : "Untrusted / Invalid"}
            </Badge>

          </div>

          <div className="space-y-5">

            {/* Issuer */}

            <div className="flex justify-between border-b border-white/10 pb-2">

              <span className="text-slate-400">
                Issuer
              </span>

              <span className="text-white text-right">
                {scanResult.ssl?.issuer || "Unknown"}
              </span>

            </div>

            {/* Subject */}

            <div className="flex justify-between border-b border-white/10 pb-2">

              <span className="text-slate-400">
                Subject
              </span>

              <span className="text-white text-right">
                {scanResult.ssl?.subject || "Unknown"}
              </span>

            </div>

            {/* Valid From */}

            <div className="flex justify-between border-b border-white/10 pb-2">

              <span className="text-slate-400">
                Valid From
              </span>

              <span className="text-white">
                {scanResult.ssl?.validFrom || "N/A"}
              </span>

            </div>

            {/* Valid To */}

            <div className="flex justify-between border-b border-white/10 pb-2">

              <span className="text-slate-400">
                Valid To
              </span>

              <span className="text-white">
                {scanResult.ssl?.validTo || "N/A"}
              </span>

            </div>

            {/* Days Remaining */}

            <div>

              <div className="flex justify-between mb-2">

                <span className="text-slate-400">
                  Days Remaining
                </span>

                <span className="text-[#00ff99] font-bold">

                  {scanResult.ssl?.daysRemaining || 0} Days

                </span>

              </div>

              <div className="w-full h-3 bg-black/40 rounded-full overflow-hidden">

                <div
                  className={`h-full transition-all duration-700 ${
                    scanResult.ssl?.expired
                      ? "bg-red-500"
                      : "bg-[#00ff99]"
                  }`}
                  style={{
                    width: `${Math.min(
                      ((scanResult.ssl?.daysRemaining || 0) / 365) * 100,
                      100
                    )}%`,
                  }}
                />

              </div>

            </div>

            {/* Certificate Status */}

            <div className="flex justify-between">

              <span className="text-slate-400">
                Certificate Status
              </span>

              <Badge
                variant={
                  scanResult.ssl?.valid && !scanResult.ssl?.expired
                    ? "emerald"
                    : "warning"
                }
              >
                {scanResult.ssl?.error
                  ? "Error"
                  : scanResult.ssl?.expired
                    ? "Expired"
                    : scanResult.ssl?.valid
                      ? "Secure"
                      : "Invalid / Untrusted"}
              </Badge>

            </div>

            {scanResult.ssl?.protocol && (
              <div className="flex justify-between border-t border-white/10 pt-2 text-xs">
                <span className="text-slate-400">TLS Protocol / Hostname</span>
                <span className="text-white">
                  {scanResult.ssl?.protocol} • {scanResult.ssl?.hostnameMatch ? "Hostname Matched" : "Mismatch"}
                </span>
              </div>
            )}

            {(scanResult.ssl?.chain?.length > 0 || scanResult.ssl?.certificateTransparency?.available) && (
              <details className="border-t border-white/10 pt-3">
                <summary className="cursor-pointer text-xs font-mono text-[#00ff99]">
                  Expand Chain ({scanResult.ssl?.chain?.length || 0}), Fingerprint & CT Logs
                </summary>
                <div className="mt-3 space-y-2 text-xs font-mono">
                  {scanResult.ssl?.fingerprint256 && (
                    <div className="text-slate-300 break-all">SHA-256: {scanResult.ssl?.fingerprint256}</div>
                  )}
                  {scanResult.ssl?.signatureAlgorithm && (
                    <div className="text-slate-300">
                      Algorithm: {scanResult.ssl?.signatureAlgorithm} ({scanResult.ssl?.publicKeyAlgorithm || "key"} {scanResult.ssl?.keySize || ""})
                    </div>
                  )}
                  {scanResult.ssl?.chain?.length > 0 && (
                    <div className="bg-black/40 p-2 rounded border border-white/5 space-y-1">
                      {scanResult.ssl?.chain.map((c: any, idx: number) => (
                        <div key={idx} className="text-slate-200">
                          [{c.role || idx + 1}] {c.subject} &lt;- {c.issuer}
                        </div>
                      ))}
                    </div>
                  )}
                  {scanResult.ssl?.certificateTransparency?.available && (
                    <div className="text-cyan-300">
                      CT (crt.sh): {scanResult.ssl?.certificateTransparency.totalObserved} historical entries observed
                    </div>
                  )}
                </div>
              </details>
            )}

          </div>

        </GlassCard>

        {/* ================= TECHNOLOGY DETECTION ================= */}

        <GlassCard glow="cyan" className="p-6">
          {(() => {
            const techPayload = scanResult.technology || {};
            const techList: any[] = Array.isArray(techPayload?.technologies)
              ? techPayload.technologies
              : Array.isArray(techPayload)
                ? techPayload
                : [];
            const confirmedCount =
              typeof techPayload.confirmedCount === "number"
                ? techPayload.confirmedCount
                : techList.filter((t) => t.status === "Confirmed").length;
            const probableCount =
              typeof techPayload.probableCount === "number"
                ? techPayload.probableCount
                : techList.filter((t) => t.status === "Probable").length;
            const possibleCount =
              typeof techPayload.possibleCount === "number"
                ? techPayload.possibleCount
                : techList.filter((t) => t.status === "Possible").length;
            const categoriesRepresented: string[] = Array.isArray(techPayload.categoriesRepresented)
              ? techPayload.categoriesRepresented
              : Array.from(new Set(techList.map((t) => t.stackCategory || t.category).filter(Boolean)));
            const conflictDetails: any[] = Array.isArray(techPayload.conflictDetails)
              ? techPayload.conflictDetails
              : [];
            const stackGraph = techPayload.stackGraph || null;

            const filteredTechs = techList.filter((t) => {
              const cat = t.stackCategory || t.category || "Other";
              if (techCategoryFilter !== "All" && cat !== techCategoryFilter) return false;
              if (techStatusFilter !== "All" && (t.status || "Possible") !== techStatusFilter) return false;
              if (
                techSearchFilter.trim() &&
                !String(t.name || "").toLowerCase().includes(techSearchFilter.trim().toLowerCase())
              ) {
                return false;
              }
              return true;
            });

            const toggleTechExpand = (key: string) => {
              setExpandedTechKeys((prev) => ({ ...prev, [key]: !prev[key] }));
            };

            return (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-bold text-[#7efeff]">
                    ⚙ Technology Detection
                  </h2>
                  <div className="flex items-center gap-2">
                    <Badge variant="cyan">{techList.length} Found</Badge>
                    {techList.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowTechStackGraph((prev) => !prev)}
                        className="text-xs px-2.5 py-1 rounded border border-white/15 text-slate-300 hover:text-white hover:border-cyan-400/40 transition"
                      >
                        {showTechStackGraph ? "Hide Stack Graph" : "Show Stack Graph"}
                      </button>
                    )}
                  </div>
                </div>

                {/* Technology Summary */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="rounded-lg border border-white/10 bg-black/30 p-3">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">Total Detected</div>
                    <div className="text-lg font-bold text-white mt-0.5">{techList.length}</div>
                  </div>
                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 p-3">
                    <div className="text-[11px] uppercase tracking-wider text-emerald-300">Confirmed</div>
                    <div className="text-lg font-bold text-emerald-400 mt-0.5">{confirmedCount}</div>
                  </div>
                  <div className="rounded-lg border border-cyan-500/25 bg-cyan-950/20 p-3">
                    <div className="text-[11px] uppercase tracking-wider text-cyan-300">Probable</div>
                    <div className="text-lg font-bold text-cyan-300 mt-0.5">{probableCount}</div>
                  </div>
                  <div className="rounded-lg border border-amber-500/25 bg-amber-950/20 p-3">
                    <div className="text-[11px] uppercase tracking-wider text-amber-300">Possible</div>
                    <div className="text-lg font-bold text-amber-300 mt-0.5">{possibleCount}</div>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/30 p-3 col-span-2 sm:col-span-1">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">Categories</div>
                    <div className="text-lg font-bold text-[#00ff99] mt-0.5">{categoriesRepresented.length}</div>
                  </div>
                </div>

                {/* Conflict & Uncertainty Banner */}
                {conflictDetails.length > 0 && (
                  <div className="rounded-lg border border-amber-500/35 bg-amber-950/25 p-4 space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                      Conflicting Evidence Detected ({conflictDetails.length})
                    </div>
                    {conflictDetails.map((conflict, idx) => (
                      <div key={idx} className="text-xs text-slate-200 border-t border-amber-500/20 pt-2 first:border-t-0 first:pt-0">
                        <span className="font-semibold text-amber-200">{conflict.type}:</span> {conflict.explanation}
                        {Array.isArray(conflict.candidates) && conflict.candidates.length > 0 && (
                          <div className="mt-1 text-[11px] text-slate-400 font-mono">
                            Candidates: {conflict.candidates.map((c: any) => `${c.name} (${c.confidence}%)`).join(" vs ")}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Technology Stack Visualization */}
                {showTechStackGraph && techList.length > 0 && stackGraph?.categories && (
                  <div className="rounded-lg border border-white/10 bg-black/25 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[#7efeff]">
                        Technology Stack Map
                      </span>
                      {Array.isArray(stackGraph.edges) &&
                        stackGraph.edges.some((e: any) => String(e.label || "").includes("Built on")) && (
                          <span className="text-[11px] text-slate-400">
                            Relationships:{" "}
                            {stackGraph.edges
                              .filter((e: any) => String(e.label || "").includes("Built on"))
                              .map((e: any) => `${String(e.to).replace("tech:", "")} → ${String(e.from).replace("tech:", "")}`)
                              .join(", ")}
                          </span>
                        )}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {Object.entries(stackGraph.categories)
                        .filter(([, items]: [string, any]) => Array.isArray(items) && items.length > 0)
                        .map(([catName, items]: [string, any]) => (
                          <div key={catName} className="rounded border border-white/10 bg-black/40 p-3">
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                              {catName}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {items.map((item: any, idx: number) => (
                                <span
                                  key={idx}
                                  className={`text-xs px-2 py-0.5 rounded border ${
                                    item.status === "Confirmed"
                                      ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-300"
                                      : item.status === "Probable"
                                        ? "border-cyan-500/40 bg-cyan-950/40 text-cyan-200"
                                        : "border-amber-500/40 bg-amber-950/40 text-amber-200"
                                  }`}
                                >
                                  {item.name}
                                  {item.version ? ` v${item.version}` : ""} ({item.confidence}%)
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {/* Filtering Controls */}
                {techList.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      value={techSearchFilter}
                      onChange={(e) => setTechSearchFilter(e.target.value)}
                      placeholder="Filter by technology name..."
                      className="rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400/50"
                    />
                    <select
                      value={techCategoryFilter}
                      onChange={(e) => setTechCategoryFilter(e.target.value)}
                      className="rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400/50"
                    >
                      <option value="All">All Categories</option>
                      {categoriesRepresented.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <select
                      value={techStatusFilter}
                      onChange={(e) => setTechStatusFilter(e.target.value)}
                      className="rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400/50"
                    >
                      <option value="All">All Classifications</option>
                      <option value="Confirmed">Confirmed (90-100%)</option>
                      <option value="Probable">Probable (70-89%)</option>
                      <option value="Possible">Possible (40-69%)</option>
                    </select>
                  </div>
                )}

                {/* Technology Cards */}
                {filteredTechs.length > 0 ? (
                  <div className="flex flex-wrap gap-3">
                    {filteredTechs.map((tech: any, index: number) => {
                      const cardKey = `${tech.name}-${tech.category}-${index}`;
                      const isExpanded = Boolean(expandedTechKeys[cardKey]);
                      const evidences: string[] = Array.isArray(tech.evidences) && tech.evidences.length > 0
                        ? tech.evidences
                        : tech.evidence
                          ? [tech.evidence]
                          : [];
                      const signals: string[] = Array.isArray(tech.signals) && tech.signals.length > 0
                        ? tech.signals
                        : tech.detectedBy
                          ? [tech.detectedBy]
                          : [];

                      return (
                        <div
                          key={cardKey}
                          className="border border-white/10 rounded-lg p-4 bg-black/30 w-full sm:w-[calc(50%-0.375rem)] space-y-2"
                        >
                          <div className="flex justify-between items-start gap-2">
                            <div>
                              <h3 className="text-white font-semibold">
                                {tech.name}
                              </h3>
                              <p className="text-[11px] text-slate-400">
                                Version:{" "}
                                <span className={tech.version ? "text-[#00ff99] font-mono" : "text-slate-500"}>
                                  {tech.version ? `v${tech.version}` : "Version Unknown"}
                                </span>
                              </p>
                            </div>
                            <Badge
                              variant={
                                tech.status === "Confirmed"
                                  ? "emerald"
                                  : tech.status === "Probable"
                                    ? "cyan"
                                    : "warning"
                              }
                            >
                              {tech.status || "Possible"}
                            </Badge>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                            <span>
                              Category: <span className="text-white">{tech.stackCategory || tech.category}</span>
                            </span>
                            <span>
                              Confidence: <span className="text-[#00ff99] font-semibold">{tech.confidence}%</span>
                            </span>
                            <span>
                              Evidence: <span className="text-white">{evidences.length}</span>
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleTechExpand(cardKey)}
                            className="text-[11px] text-[#7efeff] hover:underline pt-1"
                          >
                            {isExpanded ? "Hide Technical Details ▲" : "Show Technical Details ▼"}
                          </button>

                          {isExpanded && (
                            <div className="mt-2 pt-2 border-t border-white/10 space-y-2 text-xs">
                              <div>
                                <span className="text-slate-400 font-semibold">Signals:</span>{" "}
                                <span className="text-white">{signals.join(", ")}</span>
                              </div>
                              <div>
                                <span className="text-slate-400 font-semibold">Evidence:</span>
                                <ul className="mt-1 space-y-1 list-disc list-inside text-slate-300 font-mono text-[11px] break-all">
                                  {evidences.map((ev, eIdx) => (
                                    <li key={eIdx}>{ev}</li>
                                  ))}
                                </ul>
                              </div>
                              {tech.versionDetails?.evidence && (
                                <div>
                                  <span className="text-slate-400 font-semibold">Version Evidence:</span>{" "}
                                  <span className="text-[#00ff99] font-mono text-[11px] break-all">
                                    {tech.versionDetails.evidence}
                                  </span>
                                </div>
                              )}
                              {tech.explanation && (
                                <div>
                                  <span className="text-slate-400 font-semibold">Explanation:</span>{" "}
                                  <span className="text-slate-200">{tech.explanation}</span>
                                </div>
                              )}
                              {Array.isArray(tech.conflictingSignals) && tech.conflictingSignals.length > 0 && (
                                <div className="text-amber-300">
                                  <span className="font-semibold">Conflicting Signals:</span>{" "}
                                  {tech.conflictingSignals.join(" | ")}
                                </div>
                              )}
                              {Array.isArray(tech.limitations) && tech.limitations.length > 0 && (
                                <div className="text-slate-400">
                                  <span className="font-semibold">Limitations:</span>{" "}
                                  {tech.limitations.join(" ")}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-8 text-slate-500">
                    {techList.length > 0
                      ? "No detected technologies match the active filters."
                      : "No technologies detected."}
                  </div>
                )}
              </div>
            );
          })()}
        </GlassCard>

      {/* ================= WHOIS INFORMATION ================= */}

      <GlassCard glow="cyan" className="p-6">

        <div className="flex items-center justify-between mb-6">

          <h2 className="text-xl font-bold text-[#7efeff]">
            🛡 WHOIS Information
          </h2>

          <Badge
            variant={
              scanResult.whois?.status === "Available"
                ? "emerald"
                : scanResult.whois?.status === "Privacy Protected" || scanResult.whois?.status === "Partially Available"
                  ? "cyan"
                  : "warning"
            }
          >
            {scanResult.whois?.status || (scanResult.whois?.error || scanResult.whois?.success === false ? "Unavailable" : "Available")}
          </Badge>

        </div>

        {(scanResult.whois?.error || scanResult.whois?.success === false) && (
          <div className="mb-4 rounded-lg bg-red-950/50 border border-red-500/30 p-3 text-xs font-mono text-red-200">
            WHOIS lookup unavailable: {scanResult.whois?.error || "Unable to retrieve WHOIS record."}
          </div>
        )}

        <div className="space-y-5">

          {/* Registrar */}

          <div className="flex justify-between border-b border-white/10 pb-2">

            <span className="text-slate-400">
              Registrar
            </span>

            <span className="text-white text-right">
              {scanResult.whois?.whois?.registrar || "Unknown"}
            </span>

          </div>

          {/* Registrant */}

          <div className="flex justify-between border-b border-white/10 pb-2">

            <span className="text-slate-400">
              Registrant
            </span>

            <span className="text-white text-right">
              {scanResult.whois?.whois?.registrant || "Hidden / Redacted"}
            </span>

          </div>

          {/* Creation Date */}

          <div className="flex justify-between border-b border-white/10 pb-2">

            <span className="text-slate-400">
              Created
            </span>

            <span className="text-white">
              {scanResult.whois?.whois?.created || "N/A"}
            </span>

          </div>

          {/* Updated */}

          <div className="flex justify-between border-b border-white/10 pb-2">

            <span className="text-slate-400">
              Updated
            </span>

            <span className="text-white">
              {scanResult.whois?.whois?.updated || "N/A"}
            </span>

          </div>

          {/* Expiry */}

          <div className="flex justify-between border-b border-white/10 pb-2">

            <span className="text-slate-400">
              Expiry Date
            </span>

            <span className="text-white">
              {scanResult.whois?.whois?.expires || "N/A"}
            </span>

          </div>

          {/* DNSSEC */}

          <div className="flex justify-between border-b border-white/10 pb-2">

            <span className="text-slate-400">
              DNSSEC
            </span>

            <Badge
              variant={
                scanResult.whois?.whois?.dnssec
                  ? "emerald"
                  : "warning"
              }
            >
              {scanResult.whois?.whois?.dnssec
                ? "Enabled"
                : "Disabled"}
            </Badge>

          </div>

          {/* Name Servers */}

          <div>

            <span className="text-slate-400 block mb-3">
              Name Servers
            </span>

            <div className="flex flex-wrap gap-2">

              {scanResult.whois?.whois?.nameServers?.length ? (

                scanResult.whois.whois.nameServers.map(
                  (server: string, index: number) => (

                    <Badge
                      key={index}
                      variant="purple"
                    >
                      {server}
                    </Badge>

                  )
                )

              ) : (

                <span className="text-slate-500">
                  No Name Servers Found
                </span>

              )}

            </div>

          </div>

        </div>

      </GlassCard>

        {/* ================= SECURITY HEADERS ================= */}

        <GlassCard glow="cyan" className="p-6">

          {(() => {
            const headersObj = scanResult.headers || {};
            const headerResults: any[] = Array.isArray(headersObj?.data?.findings)
              ? headersObj.data.findings
              : Array.isArray(headersObj?.findings)
                ? headersObj.findings
                : [];
            const headerError = headersObj?.error || (Array.isArray(headersObj?.errors) ? headersObj.errors[0] : null);
            const headerSuccess = headersObj?.success !== false && !headerError;
            const headerRisk = headersObj?.risk || headersObj?.data?.risk;
            const headerSummary = headersObj?.summary || headersObj?.data?.summary;

            return (
              <>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-xl font-bold text-[#7efeff]">
                    🛡 Security Headers
                  </h2>
                  <div className="flex items-center gap-2">
                    {headerRisk?.level && headerRisk.level !== "Unknown" && (
                      <Badge
                        variant={
                          headerRisk.level === "Low"
                            ? "emerald"
                            : "warning"
                        }
                      >
                        Risk: {headerRisk.level} ({headerRisk.score})
                      </Badge>
                    )}
                    <Badge variant="cyan">
                      {headerResults.length} CHECKED
                    </Badge>
                  </div>
                </div>

                {headerSummary && (
                  <div className="grid grid-cols-3 gap-2 mb-4 text-center font-mono text-xs">
                    <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 py-2">
                      <div className="text-emerald-400 font-bold text-sm">{headerSummary.present ?? 0}</div>
                      <div className="text-slate-400">Present</div>
                    </div>
                    <div className="rounded-lg bg-amber-500/10 border border-amber-500/20 py-2">
                      <div className="text-amber-300 font-bold text-sm">{headerSummary.weak ?? 0}</div>
                      <div className="text-slate-400">Weak</div>
                    </div>
                    <div className="rounded-lg bg-red-500/10 border border-red-500/20 py-2">
                      <div className="text-red-400 font-bold text-sm">{headerSummary.missing ?? 0}</div>
                      <div className="text-slate-400">Missing</div>
                    </div>
                  </div>
                )}

                {!headerSuccess || headerError ? (
                  <div className="rounded-lg bg-red-950/50 border border-red-500/30 p-4 text-xs font-mono text-red-200">
                    Headers could not be checked due to scan error: {headerError || "Request failed."}
                  </div>
                ) : headerResults.length === 0 ? (
                  <div className="text-center py-8 text-slate-500 text-sm">
                    No security header results available.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {headerResults.map((item: any, index: number) => {
                      const status = item.status || "Missing";
                      const isPresent = status === "Present";
                      const isWeak = status === "Weak";
                      return (
                        <div
                          key={item.header || index}
                          className="border border-white/10 rounded-lg p-3.5 bg-black/30 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-white font-semibold font-mono text-sm">
                              {item.header}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <Badge variant={item.severity === "Info" ? "cyan" : "warning"}>
                                {item.severity || "Info"}
                              </Badge>
                              <Badge variant={isPresent ? "emerald" : "warning"}>
                                {status}
                              </Badge>
                            </div>
                          </div>

                          {item.value && item.value !== "-" && (
                            item.value.length > 120 ? (
                              <div className="space-y-1">
                                <p className="text-xs font-mono text-[#7efeff] break-all bg-black/40 px-2.5 py-1.5 rounded border border-white/5">
                                  {item.value.slice(0, 120)}...
                                </p>
                                <details>
                                  <summary className="cursor-pointer text-[11px] font-mono text-cyan-400 hover:underline">
                                    View full header value ({item.value.length} chars)
                                  </summary>
                                  <p className="mt-1 text-xs font-mono text-[#7efeff] break-all bg-black/50 px-2.5 py-2 rounded border border-white/10">
                                    {item.value}
                                  </p>
                                </details>
                              </div>
                            ) : (
                              <p className="text-xs font-mono text-[#7efeff] break-all bg-black/40 px-2.5 py-1.5 rounded border border-white/5">
                                {item.value}
                              </p>
                            )
                          )}

                          {item.description && (
                            <p className="text-xs text-slate-300">
                              {item.description}
                            </p>
                          )}

                          {item.recommendation && (!isPresent || isWeak) && (
                            <p className="text-xs text-amber-200/90">
                              Recommendation: {item.recommendation}
                            </p>
                          )}
                        </div>
                      );
                    })}

                    {headerSummary?.cspAnalysis && (
                      <details className="border border-cyan-500/20 rounded-lg p-3 bg-black/30">
                        <summary className="cursor-pointer text-xs font-mono text-[#7efeff] font-semibold">
                          CSP Directive Technical Breakdown ({headerSummary.cspAnalysis.directives?.length || 0} directives)
                        </summary>
                        <div className="mt-2.5 space-y-2 text-xs font-mono">
                          {headerSummary.cspAnalysis.issues?.length > 0 && (
                            <div className="text-amber-300">
                              Observations: {headerSummary.cspAnalysis.issues.join("; ")}
                            </div>
                          )}
                          {headerSummary.cspAnalysis.duplicateDirectives?.length > 0 && (
                            <div className="text-amber-300">
                              Duplicate directives: {headerSummary.cspAnalysis.duplicateDirectives.join(", ")}
                            </div>
                          )}
                          <div className="space-y-1 max-h-40 overflow-y-auto bg-black/40 p-2 rounded border border-white/5">
                            {(headerSummary.cspAnalysis.directives || []).map((dir: string, i: number) => (
                              <div key={i} className="text-slate-300 break-all">{dir}</div>
                            ))}
                          </div>
                        </div>
                      </details>
                    )}
                  </div>
                )}
              </>
            );
          })()}

        </GlassCard>

        {/* robots.txt */}

        <GlassCard glow="emerald" className="p-6">

          {/* Header */}
          <div className="flex items-center justify-between mb-6">

            <h2 className="text-2xl font-bold text-[#00ff99] flex items-center gap-3">
              🤖 robots.txt
            </h2>

            <Badge
              variant={
                scanResult.robots?.status === "Found" || scanResult.robots?.exists
                  ? "emerald"
                  : scanResult.robots?.status === "Not Found" || scanResult.robots?.statusCategory === "Missing"
                    ? "cyan"
                    : "warning"
              }
            >
              {scanResult.robots?.status || (scanResult.robots?.exists ? "Found" : scanResult.robots?.error ? "Unreachable" : "Not Found")}
            </Badge>

          </div>

          {/* Status */}
          <div className="border-b border-white/10 pb-4 mb-4">

            <p className="text-slate-400 text-sm">
              Status
            </p>

            <p className="text-white text-lg font-semibold">
              {scanResult.robots?.exists
                ? "robots.txt Found"
                : scanResult.robots?.error
                  ? `Unreachable (${scanResult.robots.error})`
                  : "robots.txt Not Found (HTTP 404)"}
            </p>

          </div>

          {/* URL */}
          <div className="border-b border-white/10 pb-4 mb-4">

            <p className="text-slate-400 text-sm">
              robots.txt URL
            </p>

            <p className="text-[#7efeff] break-all">
              {scanResult.robots.url || "N/A"}
            </p>

          </div>

          {/* Sitemap */}
          <div className="border-b border-white/10 pb-4 mb-4">

            <p className="text-slate-400 text-sm">
              Sitemap
            </p>

            {scanResult.robots.sitemaps ? (

              <Badge variant="cyan">
                {scanResult.robots.sitemaps}
              </Badge>

            ) : (

              <span className="text-slate-500">
                No Sitemap Found
              </span>

            )}

          </div>

          {/* Rules Count */}
          <div className="border-b border-white/10 pb-4 mb-4">

            <div className="flex justify-between">

              <span className="text-slate-400">
                Total Disallow Rules
              </span>

              <Badge variant="purple">
                {robotsDisallow.length}
              </Badge>

            </div>

          </div>

          {/* Top Rules */}
          <div>

            <p className="text-slate-300 mb-3">
              Top Disallow Rules
            </p>

            <div className="space-y-2">

              {robotsDisallow.length > 0 ? (

              robotsDisallow
                .slice(
                  0,
                  showAllRobotsRules
                    ? robotsDisallow.length
                    : 8
                )
                  .map((rule: string, index: number) => (

                    <div
                      key={index}
                      className="bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
                    >
                      {rule}
                    </div>

                  ))

              ) : (

                <p className="text-slate-500">
                  No Disallow Rules
                </p>

              )}

            </div>

            {robotsDisallow.length > 8 && (

              <div className="mt-4 text-center">

              <button
                onClick={() => setShowAllRobotsRules(!showAllRobotsRules)}
                className="px-4 py-2 rounded-lg bg-[#00ff99]/15 border border-[#00ff99]/40
                          text-[#00ff99] hover:bg-[#00ff99]/25 transition-all"
              >
                {showAllRobotsRules
                  ? "Show Less"
                  : `+ ${robotsDisallow.length - 8} More Rules`}
              </button>

              </div>

            )}

          </div>

        </GlassCard>






      {/* ================= METADATA ================= */}

      <GlassCard glow="emerald" className="p-6">

        {(() => {
          const metaEnvelope = scanResult.metadata || {};
          const meta = metaEnvelope.metadata || metaEnvelope.data?.metadata || {};
          const sources = meta.sources || {};
          const metaError = metaEnvelope.error || (Array.isArray(metaEnvelope.errors) ? metaEnvelope.errors[0] : null);
          const metaSuccess = metaEnvelope.success !== false && !metaError;

          const rawKeywords = meta.keywords ?? metaEnvelope.keywords;
          const keywordsList: string[] = Array.isArray(rawKeywords)
            ? rawKeywords.filter(Boolean)
            : typeof rawKeywords === "string" && rawKeywords.trim()
              ? rawKeywords.split(",").map((k: string) => k.trim()).filter(Boolean)
              : [];

          const ogCount = meta.openGraph ? Object.keys(meta.openGraph).length : 0;
          const twitterCount = meta.twitterCard ? Object.keys(meta.twitterCard).length : 0;
          const jsonLdCount = Array.isArray(meta.jsonLd) ? meta.jsonLd.length : 0;

          const renderMetaRow = (label: string, value: string | null | undefined, source?: string | null) => {
            const available = Boolean(value && String(value).trim());
            return (
              <div className="border-b border-white/10 pb-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 text-xs">{label}</span>
                  <div className="flex items-center gap-1.5">
                    {source && (
                      <span className="text-[10px] font-mono text-cyan-300/80 bg-cyan-500/10 border border-cyan-500/20 px-1.5 py-0.5 rounded">
                        {source}
                      </span>
                    )}
                    <Badge variant={available ? "emerald" : "cyan"}>
                      {available ? "Available" : "Missing"}
                    </Badge>
                  </div>
                </div>
                <p className={`${available ? "text-white" : "text-slate-500 italic"} text-sm break-words`}>
                  {available ? value : "Not provided by website"}
                </p>
              </div>
            );
          };

          return (
            <>
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-xl font-bold text-[#00ff99]">
                    📄 Metadata Analysis
                  </h2>
                  {meta.completeness && (
                    <p className="text-xs font-mono text-slate-400 mt-1">
                      Completeness: {meta.completeness.score}% ({meta.completeness.level})
                      {meta.jsonLdTypes?.length > 0 ? ` • Schema: ${meta.jsonLdTypes.join(", ")}` : ""}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="cyan">OG: {ogCount}</Badge>
                  <Badge variant="cyan">Twitter: {twitterCount}</Badge>
                  <Badge variant="purple">JSON-LD: {jsonLdCount}</Badge>
                </div>
              </div>

              {!metaSuccess || metaError ? (
                <div className="rounded-lg bg-red-950/50 border border-red-500/30 p-4 text-xs font-mono text-red-200">
                  Metadata extraction error: {metaError || "Failed to retrieve page metadata."}
                </div>
              ) : (
                <div className="space-y-4">
                  {renderMetaRow("Title", meta.title, sources.title)}
                  {renderMetaRow("Description", meta.description, sources.description)}
                  {renderMetaRow("Author", meta.author, sources.author)}
                  {renderMetaRow("Publisher / Site Name", meta.publisher || meta.siteName, sources.publisher)}
                  {renderMetaRow("Published Date", meta.publishedDate || meta.date, sources.date)}
                  {renderMetaRow("Modified Date", meta.modifiedDate, sources.modifiedDate)}
                  {renderMetaRow("Charset", meta.charset || metaEnvelope.charset, sources.charset)}
                  {renderMetaRow("Language", meta.lang, sources.lang)}
                  {renderMetaRow("Viewport", meta.viewport || metaEnvelope.viewport, sources.viewport)}
                  {renderMetaRow("Generator", meta.generator || metaEnvelope.generator, sources.generator)}
                  {renderMetaRow("Canonical URL", meta.canonicalUrl, sources.canonicalUrl)}

                  {/* Keywords */}
                  <div className="border-b border-white/10 pb-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-slate-400 text-xs">Keywords</span>
                      <Badge variant={keywordsList.length > 0 ? "emerald" : "cyan"}>
                        {keywordsList.length > 0 ? `${keywordsList.length} Found` : "Missing"}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {keywordsList.length > 0 ? (
                        keywordsList.map((item: string, index: number) => (
                          <Badge key={index} variant="purple">
                            {item}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-slate-500 text-sm italic">
                          Not provided by website
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Favicon & Logo */}
                  <div className="grid grid-cols-2 gap-4 border-b border-white/10 pb-4">
                    <div>
                      <p className="text-slate-400 text-xs mb-2">Favicon</p>
                      {meta.favicon ? (
                        <img
                          src={meta.favicon}
                          alt="Favicon"
                          className="w-10 h-10 rounded bg-white p-1"
                        />
                      ) : (
                        <p className="text-slate-500 text-xs italic">Not provided by website</p>
                      )}
                    </div>
                    <div>
                      <p className="text-slate-400 text-xs mb-2">Website Logo</p>
                      {meta.logo ? (
                        <img
                          src={meta.logo}
                          alt="Logo"
                          className="w-12 h-12 rounded-lg bg-white p-1"
                        />
                      ) : (
                        <p className="text-slate-500 text-xs italic">Not provided by website</p>
                      )}
                    </div>
                  </div>

                  {/* Preview Image */}
                  <div className="border-b border-white/10 pb-4">
                    <p className="text-slate-400 text-xs mb-2">Preview Image</p>
                    {meta.image ? (
                      <img
                        src={meta.image}
                        alt="Preview"
                        className="rounded-lg border border-white/10 max-h-48 object-contain"
                      />
                    ) : (
                      <p className="text-slate-500 text-xs italic">Not provided by website</p>
                    )}
                  </div>

                  {/* Source URL */}
                  <div>
                    <p className="text-slate-400 text-xs mb-1">Source URL</p>
                    {meta.url ? (
                      <a
                        href={meta.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-cyan-400 text-xs break-all hover:underline"
                      >
                        {meta.url}
                      </a>
                    ) : (
                      <span className="text-slate-500 text-xs italic">Not provided by website</span>
                    )}
                  </div>
                </div>
              )}
            </>
          );
        })()}

      </GlassCard>

      </div>

      {/* ================= INVESTIGATION HANDOFF ================= */}
      <GlassCard glow="emerald" className="p-6">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <Send size={20} className="text-[#00ff99]" />
              Transfer to Investigation
            </h3>
            <p className="text-slate-400 text-sm mt-1">
              Send complete Recon intelligence results for <span className="text-[#00ff99] font-mono">{scannedTarget || targetInput}</span> to the Investigation workspace.
            </p>
          </div>

          <GlowButton
            variant="primary"
            onClick={handleSendToInvestigate}
            disabled={isSendingToInvestigate}
            className="whitespace-nowrap px-6 py-3 font-semibold"
          >
            {isSendingToInvestigate ? (
              <span className="flex items-center gap-2">
                <Loader2 size={16} className="animate-spin" />
                Sending...
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <Send size={16} />
                SEND TO INVESTIGATE
              </span>
            )}
          </GlowButton>
        </div>

        {investigateStatus && (
          <div
            className={
              investigateStatus.type === "success"
                ? "mt-4 p-4 rounded-xl border flex items-center gap-3 text-sm bg-[#00ff99]/10 border-[#00ff99]/30 text-[#00ff99]"
                : "mt-4 p-4 rounded-xl border flex items-center gap-3 text-sm bg-red-500/10 border-red-500/30 text-red-400"
            }
          >
            {investigateStatus.type === "success" ? (
              <CheckCircle2 size={18} className="shrink-0 text-[#00ff99]" />
            ) : (
              <AlertCircle size={18} className="shrink-0 text-red-400" />
            )}
            <p className="font-medium">{investigateStatus.message}</p>
          </div>
        )}
      </GlassCard>

      </div>

      )}

    </div>
  );
};