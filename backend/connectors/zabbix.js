// connectors/zabbix.js
// Connexion à l'API Zabbix pour récupérer :
// - Disponibilité des hôtes (serveurs, NAS, switches)
// - État des jobs de backup
// - Alertes actives

const axios = require("axios");

class ZabbixConnector {
  constructor(config) {
    this.url    = config.url;    // Ex: http://192.168.1.x/zabbix/api_jsonrpc.php
    this.user   = config.user;
    this.pass   = config.pass;
    this.token  = null;
    this.tokenExpiry = null;
  }

  async getToken() {
    // Reuse token if valid (< 50min)
    if (this.token && this.tokenExpiry && Date.now() < this.tokenExpiry) {
      return this.token;
    }
    const res = await this._rpc("user.login", { username: this.user, password: this.pass });
    this.token = res;
    this.tokenExpiry = Date.now() + 50 * 60 * 1000;
    return this.token;
  }

  async _rpc(method, params) {
    const body = {
      jsonrpc: "2.0",
      method,
      params,
      id: 1,
      ...(this.token && method !== "user.login" ? { auth: this.token } : {}),
    };
    const { data } = await axios.post(this.url, body, {
      headers: { "Content-Type": "application/json" },
      timeout: 10000,
    });
    if (data.error) throw new Error(`Zabbix error: ${data.error.data || data.error.message}`);
    return data.result;
  }

  // Récupère la disponibilité de tous les hôtes surveillés
  async getHostsAvailability() {
    await this.getToken();
    const hosts = await this._rpc("host.get", {
      output: ["hostid","host","name","available","status","error"],
      selectInterfaces: ["ip"],
      filter: { status: 0 }, // 0 = monitored
    });

    const total     = hosts.length;
    const available = hosts.filter(h => h.available === "1").length;
    const problems  = hosts.filter(h => h.available === "2").length; // 2 = unavailable
    const uptimePct = total > 0 ? Math.round((available / total) * 100 * 10) / 10 : 0;

    return {
      total,
      available,
      unavailable: problems,
      unknown: total - available - problems,
      uptimePct,
      hosts: hosts.map(h => ({
        id: h.hostid,
        name: h.name,
        host: h.host,
        ip: h.interfaces?.[0]?.ip || "—",
        available: h.available === "1",
        status: h.available === "1" ? "up" : h.available === "2" ? "down" : "unknown",
        error: h.error || null,
      })),
    };
  }

  // Récupère l'état des jobs de backup (via items/triggers spécifiques)
  async getBackupStatus() {
    await this.getToken();
    // Cherche les triggers liés aux backups par nom
    const triggers = await this._rpc("trigger.get", {
      output: ["triggerid","description","priority","value","lastchange"],
      search: { description: "backup" },
      searchWildcardsEnabled: true,
      selectHosts: ["name"],
      sortfield: "lastchange",
      sortorder: "DESC",
    });

    const total   = triggers.length;
    const ok      = triggers.filter(t => t.value === "0").length;  // 0 = OK
    const problem = triggers.filter(t => t.value === "1").length;  // 1 = PROBLEM

    return {
      total,
      ok,
      problems: problem,
      successRate: total > 0 ? Math.round((ok / total) * 100) : 100,
      triggers: triggers.map(t => ({
        id: t.triggerid,
        name: t.description,
        host: t.hosts?.[0]?.name || "—",
        status: t.value === "0" ? "ok" : "problem",
        priority: parseInt(t.priority),
        lastChange: t.lastchange ? new Date(parseInt(t.lastchange) * 1000).toISOString() : null,
      })),
    };
  }

  // Récupère les alertes actives (problèmes en cours)
  async getActiveProblems() {
    await this.getToken();
    const problems = await this._rpc("problem.get", {
      output: ["eventid","name","severity","clock","acknowledged"],
      selectHosts: ["name"],
      recent: true,
      sortfield: "clock",
      sortorder: "DESC",
      limit: 20,
    });

    return {
      count: problems.length,
      critical: problems.filter(p => parseInt(p.severity) >= 4).length,
      high:     problems.filter(p => parseInt(p.severity) === 3).length,
      medium:   problems.filter(p => parseInt(p.severity) === 2).length,
      info:     problems.filter(p => parseInt(p.severity) <= 1).length,
      problems: problems.map(p => ({
        id: p.eventid,
        name: p.name,
        host: p.hosts?.[0]?.name || "—",
        severity: parseInt(p.severity),
        acknowledged: p.acknowledged === "1",
        time: new Date(parseInt(p.clock) * 1000).toISOString(),
      })),
    };
  }

  // KPI global Zabbix
  async getKPIs() {
    try {
      const [availability, backup, problems] = await Promise.all([
        this.getHostsAvailability(),
        this.getBackupStatus(),
        this.getActiveProblems(),
      ]);
      return {
        source: "zabbix",
        timestamp: new Date().toISOString(),
        availability,
        backup,
        problems,
        kpis: {
          serverUptime:   availability.uptimePct,
          backupSuccess:  backup.successRate,
          activeProblems: problems.count,
          criticalAlerts: problems.critical,
        },
      };
    } catch(e) {
      return { source: "zabbix", error: e.message, timestamp: new Date().toISOString() };
    }
  }
}

module.exports = ZabbixConnector;
