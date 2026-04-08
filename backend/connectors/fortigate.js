// connectors/fortigate.js
// Parse les logs syslog FortiGate depuis un fichier sur le NAS
// Le NAS reçoit les syslogs UDP:514 et les écrit dans un fichier
// Ce connecteur lit et analyse ce fichier

const fs   = require("fs");
const path = require("path");
const readline = require("readline");

class FortiGateConnector {
  constructor(config) {
    // Chemin vers le fichier syslog sur le NAS (monté en réseau ou local)
    // Ex: /mnt/nas/syslog/fortigate.log  ou  \\NAS\syslog\fortigate.log
    this.logPath  = config.logPath || process.env.FORTIGATE_LOG_PATH || "/mnt/nas/syslog/fortigate.log";
    this.maxLines = config.maxLines || 10000; // Analyser les N dernières lignes
  }

  // Parse une ligne syslog FortiGate
  _parseLine(line) {
    const fields = {};
    // Format: key=value key="value with spaces"
    const regex  = /(\w+)=(?:"([^"]*)"|([\w\.\-\/\:]+))/g;
    let m;
    while ((m = regex.exec(line)) !== null) {
      fields[m[1]] = m[2] !== undefined ? m[2] : m[3];
    }
    return fields;
  }

  // Lit les N dernières lignes d'un fichier
  async _readLastLines(filePath, maxLines) {
    return new Promise((resolve, reject) => {
      const lines = [];
      const rl = readline.createInterface({
        input: fs.createReadStream(filePath),
        crlfDelay: Infinity,
      });
      rl.on("line", line => {
        lines.push(line);
        if (lines.length > maxLines) lines.shift();
      });
      rl.on("close", () => resolve(lines));
      rl.on("error", reject);
    });
  }

  async getSecurityStats(hoursBack = 24) {
    // Vérifier que le fichier existe
    if (!fs.existsSync(this.logPath)) {
      return {
        error: `Fichier syslog introuvable: ${this.logPath}`,
        hint:  "Vérifiez que le NAS est monté et que FortiGate envoie ses syslogs vers ce chemin",
      };
    }

    const lines    = await this._readLastLines(this.logPath, this.maxLines);
    const cutoff   = Date.now() - hoursBack * 3600 * 1000;

    const stats = {
      blockedConnections:    0,
      intrusions:            0,
      virusDetected:         0,
      failedVPNLogins:       0,
      successfulVPNLogins:   0,
      adminLogins:           0,
      failedAdminLogins:     0,
      allowedTraffic:        0,
      deniedTraffic:         0,
      criticalEvents:        [],
      topBlockedSrcIPs:      {},
      topTargetedPorts:      {},
    };

    for (const line of lines) {
      if (!line.trim()) continue;
      const f = this._parseLine(line);

      // Filtrer par date si disponible
      if (f.date && f.time) {
        const ts = new Date(`${f.date} ${f.time}`).getTime();
        if (ts < cutoff) continue;
      }

      const type    = f.type || "";
      const subtype = f.subtype || "";
      const action  = f.action || "";
      const level   = f.level || "";

      // Traffic logs
      if (type === "traffic") {
        if (action === "deny" || action === "blocked") stats.deniedTraffic++;
        else stats.allowedTraffic++;
        if (f.srcip) stats.topBlockedSrcIPs[f.srcip] = (stats.topBlockedSrcIPs[f.srcip]||0)+1;
        if (f.dstport) stats.topTargetedPorts[f.dstport] = (stats.topTargetedPorts[f.dstport]||0)+1;
      }

      // Security events
      if (type === "utm" || type === "security") {
        if (subtype === "ips" || subtype === "intrusion") stats.intrusions++;
        if (subtype === "virus" || subtype === "antivirus") stats.virusDetected++;
        if (subtype === "webfilter" && action === "blocked") stats.blockedConnections++;
      }

      // VPN events
      if (type === "event" && (subtype === "vpn" || subtype === "ssl-vpn")) {
        if (action === "ssl-login-fail" || action === "tunnel-down") stats.failedVPNLogins++;
        else if (action === "ssl-login" || action === "tunnel-up") stats.successfulVPNLogins++;
      }

      // Admin login events
      if (type === "event" && subtype === "system") {
        if (f.msg?.includes("admin login")) {
          if (level === "warning" || f.msg?.includes("failed")) stats.failedAdminLogins++;
          else stats.adminLogins++;
        }
      }

      // Événements critiques
      if (level === "critical" || level === "emergency" || level === "alert") {
        stats.criticalEvents.push({
          time: `${f.date||""} ${f.time||""}`.trim(),
          type, subtype,
          msg: f.msg || f.logdesc || "",
          src: f.srcip || "—",
          dst: f.dstip || "—",
        });
      }
    }

    // Top 5 IPs bloquées
    stats.topBlockedSrcIPs = Object.entries(stats.topBlockedSrcIPs)
      .sort((a,b) => b[1]-a[1]).slice(0,5)
      .map(([ip,count]) => ({ ip, count }));

    // Top 5 ports ciblés
    stats.topTargetedPorts = Object.entries(stats.topTargetedPorts)
      .sort((a,b) => b[1]-a[1]).slice(0,5)
      .map(([port,count]) => ({ port, count }));

    stats.criticalEvents = stats.criticalEvents.slice(-20);

    // Score de sécurité (0-100)
    const securityScore = Math.max(0, 100
      - (stats.intrusions * 10)
      - (stats.virusDetected * 15)
      - (stats.failedAdminLogins * 5)
      - (stats.criticalEvents.length * 3)
    );

    return { ...stats, securityScore, analyzedLines: lines.length };
  }

  async getKPIs() {
    try {
      const stats = await this.getSecurityStats(24);
      if (stats.error) return { source: "fortigate", error: stats.error, hint: stats.hint, timestamp: new Date().toISOString() };
      return {
        source: "fortigate",
        timestamp: new Date().toISOString(),
        stats,
        kpis: {
          securityScore:    stats.securityScore,
          intrusions:       stats.intrusions,
          virusDetected:    stats.virusDetected,
          blockedThreats:   stats.blockedConnections,
          failedAdminLogins:stats.failedAdminLogins,
          criticalEvents:   stats.criticalEvents.length,
        },
      };
    } catch(e) {
      return { source: "fortigate", error: e.message, timestamp: new Date().toISOString() };
    }
  }
}

module.exports = FortiGateConnector;
