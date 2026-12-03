import React, { useState, useEffect } from 'react';
import { GlassCard } from '../ui/GlassCard';
import { Badge } from '../ui/Badge';
import {
  Globe,
  Shield,
  Server,
  FileCode,
  Lock,
  Search,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Layers,
  Database,
  Info
} from 'lucide-react';

interface ReconnaissanceResultsViewerProps {
  reconData: any;
  target?: string;
  activeFinding?: any;
}

export const ReconnaissanceResultsViewer: React.FC<ReconnaissanceResultsViewerProps> = ({
  reconData,
  target,
  activeFinding,
}) => {
  const d = reconData || {};

  // Auto-expand relevant sections based on current finding category
  const activeCategory = (activeFinding?.category || '').toLowerCase();
  const activeQuestion = (activeFinding?.question || '').toLowerCase();

  const isHeadersRelevant = activeCategory.includes('header') || activeQuestion.includes('header') || activeQuestion.includes('csp') || activeQuestion.includes('hsts') || activeQuestion.includes('frame');
  const isDnsRelevant = activeCategory.includes('dns') || activeCategory.includes('infrastructure') || activeQuestion.includes('dns') || activeQuestion.includes('nameserver') || activeQuestion.includes('ip');
  const isRobotsRelevant = activeCategory.includes('exposure') || activeQuestion.includes('robot') || activeQuestion.includes('crawler') || activeQuestion.includes('path');
  const isTechRelevant = activeCategory.includes('technology') || activeCategory.includes('information disclosure') || activeQuestion.includes('server') || activeQuestion.includes('banner');
  const isSslRelevant = activeCategory.includes('ssl') || activeQuestion.includes('ssl') || activeQuestion.includes('certificate');
  const isWhoisRelevant = activeCategory.includes('whois') || activeQuestion.includes('whois') || activeQuestion.includes('registrar');

  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    headers: true,
    dns: true,
    ssl: true,
    whois: false,
    tech: true,
    robots: true,
    metadata: false,
  });

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  // Expand the active section when current finding changes
  useEffect(() => {
    if (isHeadersRelevant) setExpandedSections(prev => ({ ...prev, headers: true }));
    if (isDnsRelevant) setExpandedSections(prev => ({ ...prev, dns: true }));
    if (isRobotsRelevant) setExpandedSections(prev => ({ ...prev, robots: true }));
    if (isTechRelevant) setExpandedSections(prev => ({ ...prev, tech: true }));
    if (isSslRelevant) setExpandedSections(prev => ({ ...prev, ssl: true }));
    if (isWhoisRelevant) setExpandedSections(prev => ({ ...prev, whois: true }));
  }, [isHeadersRelevant, isDnsRelevant, isRobotsRelevant, isTechRelevant, isSslRelevant, isWhoisRelevant]);

  const toggleSection = (key: string) => {
    setExpandedSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCopy = (text: string, key: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // Safe data extraction from real reconData
  const domainData = d.domain || {};
  const ipAddresses: string[] = Array.isArray(domainData.ipAddresses)
    ? domainData.ipAddresses
    : domainData.a || (domainData.ip ? [domainData.ip] : (d.website?.ip ? [d.website.ip] : []));
  const nameServers: string[] = Array.isArray(domainData.nameServers)
    ? domainData.nameServers
    : Array.isArray(domainData.ns) ? domainData.ns : [];
  const mxRecords: any[] = Array.isArray(domainData.mxRecords)
    ? domainData.mxRecords
    : Array.isArray(domainData.mx) ? domainData.mx : [];
  const txtRecords: any[] = Array.isArray(domainData.txtRecords)
    ? domainData.txtRecords
    : Array.isArray(domainData.txt) ? domainData.txt : [];

  const websiteData = d.website || {};
  const sslData = d.ssl || null;
  const whoisData = d.whois?.whois || (d.whois?.domain ? d.whois : null);

  // Security Headers: extract findings array or construct from raw headers
  let headerFindings: any[] = [];
  if (Array.isArray(d.headers?.findings)) {
    headerFindings = d.headers.findings;
  } else if (typeof d.headers === 'object' && d.headers !== null) {
    const commonHeaders = [
      { key: 'content-security-policy', name: 'Content-Security-Policy', desc: 'Restricts script and resource origins' },
      { key: 'strict-transport-security', name: 'Strict-Transport-Security', desc: 'Enforces HTTPS communication' },
      { key: 'x-frame-options', name: 'X-Frame-Options', desc: 'Restricts iframe embedding (Clickjacking mitigation)' },
      { key: 'x-content-type-options', name: 'X-Content-Type-Options', desc: 'Prevents MIME sniffing' },
      { key: 'referrer-policy', name: 'Referrer-Policy', desc: 'Controls referrer data sent in requests' },
      { key: 'permissions-policy', name: 'Permissions-Policy', desc: 'Regulates browser APIs and hardware access' },
    ];
    headerFindings = commonHeaders.map(ch => {
      const val = d.headers[ch.key] || d.headers[ch.name] || d.headers[ch.key.toUpperCase()];
      return {
        header: ch.name,
        status: val ? 'Present' : 'Missing',
        severity: val ? 'Info' : (ch.key.includes('policy') || ch.key.includes('security') ? 'High' : 'Medium'),
        value: val || 'Not set',
        description: ch.desc,
      };
    });
  }

  // Technologies
  let technologies: any[] = [];
  if (Array.isArray(d.technology)) {
    technologies = d.technology;
  } else if (Array.isArray(d.technology?.categories)) {
    technologies = d.technology.categories.flatMap((c: any) =>
      Array.isArray(c.technologies) ? c.technologies : [{ name: c.name, category: 'Stack' }]
    );
  } else if (typeof d.technology === 'object' && d.technology !== null) {
    technologies = Object.entries(d.technology).map(([name, val]: [string, any]) => ({
      name,
      category: typeof val === 'string' ? val : 'Detected Stack',
    }));
  }

  // Robots
  const robotsData = d.robots || null;
  const robotsDisallow: string[] = Array.isArray(robotsData?.disallow) ? robotsData.disallow : [];

  // Metadata
  const metadataData = d.metadata?.metadata || d.metadata || {};

  return (
    <GlassCard glow="emerald" className="p-5 space-y-4 border border-[#00ff99]/30 font-mono text-white">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-xs text-[#00ff99] font-bold uppercase tracking-wider">
            <Database size={15} />
            <span>RECONNAISSANCE RESULTS // TARGET INTELLIGENCE DOSSIER</span>
          </div>
          <p className="text-[11px] text-slate-400">
            Real reconnaissance engine scan output against{' '}
            <span className="text-[#7efeff] font-bold">{target || d.target || domainData.domain || 'Target Host'}</span>. Inspect the data below to answer the AI Mentor questions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Quick search filter */}
          <div className="relative">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Filter recon data..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="bg-black/60 border border-white/10 rounded-lg pl-7 pr-2.5 py-1 text-[11px] text-white focus:outline-none focus:border-[#00ff99]/50 w-36 sm:w-44"
            />
          </div>

          <button
            onClick={() => {
              const allOpen = Object.values(expandedSections).every(Boolean);
              setExpandedSections({
                headers: !allOpen,
                dns: !allOpen,
                ssl: !allOpen,
                whois: !allOpen,
                tech: !allOpen,
                robots: !allOpen,
                metadata: !allOpen,
              });
            }}
            className="px-2.5 py-1 rounded bg-black/40 hover:bg-white/10 border border-white/10 text-[11px] text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            {Object.values(expandedSections).every(Boolean) ? 'Collapse All' : 'Expand All'}
          </button>
        </div>
      </div>

      <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
        {/* ================================================================= */}
        {/* SECTION 1: SECURITY HEADERS                                      */}
        {/* ================================================================= */}
        {(headerFindings.length > 0 || d.headers) && (
          <div className={`rounded-xl border transition-all ${
            isHeadersRelevant
              ? 'border-[#00ff99]/60 bg-black/70 shadow-[0_0_12px_rgba(0,255,153,0.15)]'
              : 'border-white/10 bg-black/50'
          }`}>
            <button
              onClick={() => toggleSection('headers')}
              className="w-full p-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
                <Shield size={14} className={isHeadersRelevant ? 'text-[#00ff99]' : 'text-slate-400'} />
                <span>Security Headers Analysis</span>
                {isHeadersRelevant && (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-[#00ff99]/20 text-[#00ff99] border border-[#00ff99]/40 font-bold animate-pulse">
                    CURRENT RELEVANT SECTION
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[11px] text-slate-400">
                  {headerFindings.filter(h => h.status === 'Missing').length} Missing Controls
                </span>
                {expandedSections.headers ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </div>
            </button>

            {expandedSections.headers && (
              <div className="p-3.5 pt-0 border-t border-white/10 space-y-3">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-black/60 text-slate-400 uppercase text-[10px] border-b border-white/10">
                      <tr>
                        <th className="py-2 px-3">Header Name</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3">Severity</th>
                        <th className="py-2 px-3">Observed Directive / Value</th>
                        <th className="py-2 px-3">Description</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {headerFindings
                        .filter(h => !searchTerm || h.header?.toLowerCase().includes(searchTerm.toLowerCase()) || h.status?.toLowerCase().includes(searchTerm.toLowerCase()))
                        .map((hf, idx) => {
                          const isMissing = hf.status === 'Missing' || hf.status === false;
                          return (
                            <tr key={idx} className="hover:bg-white/[0.02]">
                              <td className="py-2 px-3 font-bold text-white whitespace-nowrap">
                                {hf.header}
                              </td>
                              <td className="py-2 px-3">
                                {isMissing ? (
                                  <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px] border border-amber-500/40">
                                    Missing
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px] border border-emerald-500/40">
                                    Present
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3">
                                <span className={`text-[10px] font-bold ${
                                  hf.severity === 'High' ? 'text-amber-400' :
                                  hf.severity === 'Medium' ? 'text-cyan-400' :
                                  'text-slate-400'
                                }`}>
                                  {hf.severity || 'Medium'}
                                </span>
                              </td>
                              <td className="py-2 px-3 font-mono text-[10px] text-slate-300 max-w-xs truncate" title={hf.value}>
                                {hf.value && hf.value !== '-' && hf.value !== 'Not set' ? hf.value : (
                                  <span className="text-slate-500 italic">Not set in response</span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-slate-400 text-[10px]">
                                {hf.description || 'Browser security defense control'}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>

                {d.headers?.risk?.grade && (
                  <div className="flex items-center justify-between p-2.5 bg-black/40 rounded-lg border border-white/5 text-[11px]">
                    <span className="text-slate-400">Calculated Header Security Score:</span>
                    <span className="text-[#00ff99] font-bold">{d.headers.risk.grade}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* SECTION 2: DNS & DOMAIN INFRASTRUCTURE                           */}
        {/* ================================================================= */}
        {(ipAddresses.length > 0 || nameServers.length > 0 || mxRecords.length > 0 || txtRecords.length > 0) && (
          <div className={`rounded-xl border transition-all ${
            isDnsRelevant
              ? 'border-[#00ff99]/60 bg-black/70 shadow-[0_0_12px_rgba(0,255,153,0.15)]'
              : 'border-white/10 bg-black/50'
          }`}>
            <button
              onClick={() => toggleSection('dns')}
              className="w-full p-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
                <Globe size={14} className={isDnsRelevant ? 'text-[#00ff99]' : 'text-slate-400'} />
                <span>DNS Records & Infrastructure Resolution</span>
                {isDnsRelevant && (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-[#00ff99]/20 text-[#00ff99] border border-[#00ff99]/40 font-bold animate-pulse">
                    CURRENT RELEVANT SECTION
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[11px] text-slate-400">
                  {ipAddresses.length} IP(s) • {nameServers.length} Nameserver(s)
                </span>
                {expandedSections.dns ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </div>
            </button>

            {expandedSections.dns && (
              <div className="p-3.5 pt-0 border-t border-white/10 space-y-3 text-xs">
                {/* IP Addresses */}
                {ipAddresses.length > 0 && (
                  <div className="p-3 bg-black/40 rounded-lg border border-white/5 space-y-1.5">
                    <span className="text-[10px] text-slate-400 font-bold uppercase">Resolved IP Addresses (A / AAAA):</span>
                    <div className="flex flex-wrap gap-2">
                      {ipAddresses.map((ip, idx) => (
                        <div key={idx} className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-white/5 border border-white/10 text-white font-mono text-[11px]">
                          <span>{ip}</span>
                          <button
                            onClick={() => handleCopy(ip, `ip-${idx}`)}
                            className="text-slate-400 hover:text-white cursor-pointer"
                            title="Copy IP"
                          >
                            {copiedKey === `ip-${idx}` ? <Check size={11} className="text-[#00ff99]" /> : <Copy size={11} />}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Nameservers */}
                {nameServers.length > 0 && (
                  <div className="p-3 bg-black/40 rounded-lg border border-white/5 space-y-1.5">
                    <span className="text-[10px] text-slate-400 font-bold uppercase">Authoritative Nameservers (NS):</span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {nameServers.map((ns, idx) => (
                        <div key={idx} className="p-2 rounded bg-white/5 border border-white/5 text-slate-200 text-[11px] truncate">
                          {ns}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* MX Records */}
                {mxRecords.length > 0 && (
                  <div className="p-3 bg-black/40 rounded-lg border border-white/5 space-y-1.5">
                    <span className="text-[10px] text-slate-400 font-bold uppercase">Mail Exchanger (MX) Records:</span>
                    <div className="space-y-1">
                      {mxRecords.map((mx, idx) => (
                        <div key={idx} className="p-2 rounded bg-white/5 border border-white/5 text-slate-200 text-[11px] flex items-center justify-between">
                          <span className="truncate">{typeof mx === 'object' ? (mx.exchange || JSON.stringify(mx)) : mx}</span>
                          {typeof mx === 'object' && mx.priority !== undefined && (
                            <span className="text-slate-500 text-[10px]">Priority: {mx.priority}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* TXT Records */}
                {txtRecords.length > 0 && (
                  <div className="p-3 bg-black/40 rounded-lg border border-white/5 space-y-1.5">
                    <span className="text-[10px] text-slate-400 font-bold uppercase">TXT & SPF Directives:</span>
                    <div className="space-y-1">
                      {txtRecords.slice(0, 4).map((txt, idx) => (
                        <div key={idx} className="p-2 rounded bg-white/5 border border-white/5 text-slate-300 text-[10px] font-mono break-all">
                          {Array.isArray(txt) ? txt.join(' ') : String(txt)}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* SECTION 3: SSL / TLS CERTIFICATE                                 */}
        {/* ================================================================= */}
        {sslData && (
          <div className={`rounded-xl border transition-all ${
            isSslRelevant
              ? 'border-[#00ff99]/60 bg-black/70 shadow-[0_0_12px_rgba(0,255,153,0.15)]'
              : 'border-white/10 bg-black/50'
          }`}>
            <button
              onClick={() => toggleSection('ssl')}
              className="w-full p-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
                <Lock size={14} className={isSslRelevant ? 'text-[#00ff99]' : 'text-slate-400'} />
                <span>SSL / TLS Certificate Profile</span>
                {isSslRelevant && (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-[#00ff99]/20 text-[#00ff99] border border-[#00ff99]/40 font-bold animate-pulse">
                    CURRENT RELEVANT SECTION
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                  sslData.expired
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                }`}>
                  {sslData.expired ? 'EXPIRED' : 'VALID'}
                </span>
                {expandedSections.ssl ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </div>
            </button>

            {expandedSections.ssl && (
              <div className="p-3.5 pt-0 border-t border-white/10 space-y-2 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="p-2.5 rounded bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase">Certificate Authority (Issuer):</span>
                    <div className="text-white font-bold text-[11px] truncate">
                      {typeof sslData.issuer === 'object' ? (sslData.issuer.O || sslData.issuer.CN || 'Verified CA') : (sslData.issuer || 'Not available')}
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase">Subject Common Name:</span>
                    <div className="text-white font-bold text-[11px] truncate">
                      {typeof sslData.subject === 'object' ? (sslData.subject.CN || sslData.subject.O || target) : (sslData.subject || target || 'Not available')}
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase">Expiration / Validity:</span>
                    <div className="text-slate-300 text-[11px]">
                      {sslData.validTo ? new Date(sslData.validTo).toLocaleDateString() : 'Active'} ({sslData.daysRemaining !== undefined ? `${sslData.daysRemaining} days left` : 'Valid'})
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase">Supported Protocol:</span>
                    <div className="text-slate-300 text-[11px]">
                      {sslData.protocol || 'TLS 1.2 / TLS 1.3'}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* SECTION 4: SERVER BANNER & DETECTED TECHNOLOGIES                 */}
        {/* ================================================================= */}
        {(websiteData.server || technologies.length > 0 || websiteData.poweredBy) && (
          <div className={`rounded-xl border transition-all ${
            isTechRelevant
              ? 'border-[#00ff99]/60 bg-black/70 shadow-[0_0_12px_rgba(0,255,153,0.15)]'
              : 'border-white/10 bg-black/50'
          }`}>
            <button
              onClick={() => toggleSection('tech')}
              className="w-full p-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
                <Server size={14} className={isTechRelevant ? 'text-[#00ff99]' : 'text-slate-400'} />
                <span>Web Server & Technology Fingerprinting</span>
                {isTechRelevant && (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-[#00ff99]/20 text-[#00ff99] border border-[#00ff99]/40 font-bold animate-pulse">
                    CURRENT RELEVANT SECTION
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[11px] text-slate-400">
                  Server: <strong className="text-white">{websiteData.server || 'Disclosed'}</strong>
                </span>
                {expandedSections.tech ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </div>
            </button>

            {expandedSections.tech && (
              <div className="p-3.5 pt-0 border-t border-white/10 space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="p-2.5 rounded bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase">HTTP Server Banner:</span>
                    <div className="text-[#00ff99] font-bold text-[11px] truncate">
                      {websiteData.server || d.headers?.server || 'Not available in reconnaissance data'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase">X-Powered-By Banner:</span>
                    <div className="text-white font-bold text-[11px] truncate">
                      {websiteData.poweredBy || 'Hidden / Not declared'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase">HTTP Status & Response:</span>
                    <div className="text-slate-300 text-[11px]">
                      Status {websiteData.statusCode || 200} ({websiteData.responseTime || '--'} ms)
                    </div>
                  </div>
                </div>

                {technologies.length > 0 && (
                  <div className="p-3 bg-black/40 rounded-lg border border-white/5 space-y-2">
                    <span className="text-[10px] text-slate-400 font-bold uppercase">
                      Detected Application Stacks & Libraries ({technologies.length}):
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {technologies.map((t, idx) => (
                        <span key={idx} className="px-2.5 py-1 rounded-md bg-white/5 border border-white/10 text-[11px] text-slate-200">
                          {typeof t === 'object' ? (t.name || JSON.stringify(t)) : t}
                          {typeof t === 'object' && t.category && (
                            <span className="text-slate-500 text-[9px] ml-1">({t.category})</span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* SECTION 5: CRAWLER DIRECTIVES (ROBOTS.TXT)                        */}
        {/* ================================================================= */}
        {robotsData && (
          <div className={`rounded-xl border transition-all ${
            isRobotsRelevant
              ? 'border-[#00ff99]/60 bg-black/70 shadow-[0_0_12px_rgba(0,255,153,0.15)]'
              : 'border-white/10 bg-black/50'
          }`}>
            <button
              onClick={() => toggleSection('robots')}
              className="w-full p-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
                <FileCode size={14} className={isRobotsRelevant ? 'text-[#00ff99]' : 'text-slate-400'} />
                <span>Crawler Directives & Endpoint Rules (robots.txt)</span>
                {isRobotsRelevant && (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-[#00ff99]/20 text-[#00ff99] border border-[#00ff99]/40 font-bold animate-pulse">
                    CURRENT RELEVANT SECTION
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[11px] text-slate-400">
                  {robotsDisallow.length} Disallow Directives
                </span>
                {expandedSections.robots ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </div>
            </button>

            {expandedSections.robots && (
              <div className="p-3.5 pt-0 border-t border-white/10 space-y-3 text-xs">
                <div className="flex items-center justify-between p-2.5 bg-black/40 rounded-lg border border-white/5 text-[11px]">
                  <span className="text-slate-400">robots.txt File State:</span>
                  <Badge variant={robotsData.exists ? 'emerald' : 'warning'}>
                    {robotsData.exists ? 'FILE AVAILABLE' : 'NOT RETURNED (404)'}
                  </Badge>
                </div>

                {robotsDisallow.length > 0 && (
                  <div className="p-3 bg-black/40 rounded-lg border border-white/5 space-y-2">
                    <span className="text-[10px] text-amber-300 font-bold uppercase flex items-center gap-1">
                      <span>Disallowed Paths Exposed to Crawlers ({robotsDisallow.length}):</span>
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5 font-mono text-[11px]">
                      {robotsDisallow.map((path, idx) => (
                        <div key={idx} className="p-1.5 rounded bg-amber-500/10 border border-amber-500/20 text-amber-200 truncate" title={path}>
                          Disallow: {path}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {robotsData.sitemaps && (
                  <div className="p-2.5 bg-black/40 rounded-lg border border-white/5 space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase">Declared Sitemap:</span>
                    <div className="text-slate-300 text-[11px] truncate">
                      {Array.isArray(robotsData.sitemaps) ? robotsData.sitemaps.join(', ') : robotsData.sitemaps}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* SECTION 6: WHOIS REGISTRATION INTELLIGENCE                       */}
        {/* ================================================================= */}
        {whoisData && (
          <div className={`rounded-xl border transition-all ${
            isWhoisRelevant
              ? 'border-[#00ff99]/60 bg-black/70 shadow-[0_0_12px_rgba(0,255,153,0.15)]'
              : 'border-white/10 bg-black/50'
          }`}>
            <button
              onClick={() => toggleSection('whois')}
              className="w-full p-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
                <Info size={14} className={isWhoisRelevant ? 'text-[#00ff99]' : 'text-slate-400'} />
                <span>WHOIS Registration Records</span>
                {isWhoisRelevant && (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-[#00ff99]/20 text-[#00ff99] border border-[#00ff99]/40 font-bold animate-pulse">
                    CURRENT RELEVANT SECTION
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[11px] text-slate-400">
                  {whoisData.registrar || 'Domain Records'}
                </span>
                {expandedSections.whois ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </div>
            </button>

            {expandedSections.whois && (
              <div className="p-3.5 pt-0 border-t border-white/10 space-y-2 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="p-2.5 rounded bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase">Registrar:</span>
                    <div className="text-white font-bold text-[11px] truncate">
                      {whoisData.registrar || 'Not available in reconnaissance data'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase">Creation Date:</span>
                    <div className="text-slate-300 text-[11px]">
                      {whoisData.created || whoisData.creationDate || 'Not available in reconnaissance data'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase">Expiration Date:</span>
                    <div className="text-slate-300 text-[11px]">
                      {whoisData.expires || whoisData.expirationDate || 'Not available in reconnaissance data'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase">Registrant:</span>
                    <div className="text-slate-300 text-[11px] truncate">
                      {whoisData.registrant || 'Redacted for Privacy'}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* SECTION 7: WEBSITE METADATA                                      */}
        {/* ================================================================= */}
        {(metadataData.title || websiteData.title) && (
          <div className="rounded-xl border border-white/10 bg-black/50">
            <button
              onClick={() => toggleSection('metadata')}
              className="w-full p-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                <Layers size={14} />
                <span>Website Metadata & HTML Directives</span>
              </div>
              {expandedSections.metadata ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {expandedSections.metadata && (
              <div className="p-3.5 pt-0 border-t border-white/10 space-y-2 text-xs">
                <div className="p-2.5 bg-black/40 rounded-lg border border-white/5 space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase">Document Title:</span>
                  <div className="text-white font-bold text-[11px]">
                    {metadataData.title || websiteData.title || 'Not available'}
                  </div>
                </div>
                {metadataData.description && (
                  <div className="p-2.5 bg-black/40 rounded-lg border border-white/5 space-y-1">
                    <span className="text-[10px] text-slate-400 uppercase">Meta Description:</span>
                    <div className="text-slate-300 text-[11px] leading-relaxed">
                      {metadataData.description}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </GlassCard>
  );
};

export default ReconnaissanceResultsViewer;
