// connectors/glpi.js
// Connexion à l'API GLPI REST pour récupérer :
// - Temps moyen de résolution des tickets
// - Taux de respect des SLA
// - Nombre de tickets par statut/priorité

const axios = require("axios");

class GLPIConnector {
  constructor(config) {
    this.url      = config.url;   // Ex: http://192.168.1.x/glpi/apirest.php
    this.appToken = config.appToken;
    this.userToken= config.userToken;
    this.sessionToken = null;
  }

  async initSession() {
    if (this.sessionToken) return this.sessionToken;
    const { data } = await axios.get(`${this.url}/initSession`, {
      headers: {
        "App-Token":  this.appToken,
        "Authorization": `user_token ${this.userToken}`,
        "Content-Type": "application/json",
      },
      timeout: 10000,
    });
    this.sessionToken = data.session_token;
    return this.sessionToken;
  }

  get headers() {
    return {
      "App-Token":     this.appToken,
      "Session-Token": this.sessionToken,
      "Content-Type":  "application/json",
    };
  }

  async _get(path, params = {}) {
    await this.initSession();
    const { data } = await axios.get(`${this.url}${path}`, {
      headers: this.headers,
      params,
      timeout: 10000,
    });
    return data;
  }

  // Tickets du mois courant
  async getTicketsStats(monthsBack = 3) {
    const now   = new Date();
    const from  = new Date(now);
    from.setMonth(from.getMonth() - monthsBack);
    const fromStr = from.toISOString().split("T")[0];

    // Recherche des tickets résolus
    const tickets = await this._get("/Ticket", {
      range:  "0-500",
      sort:   "date_mod",
      order:  "DESC",
      "criteria[0][field]":  "15",       // date_creation
      "criteria[0][searchtype]": "morethan",
      "criteria[0][value]": fromStr,
      "forcedisplay[0]": "2",   // name
      "forcedisplay[1]": "15",  // date creation
      "forcedisplay[2]": "17",  // date clôture
      "forcedisplay[3]": "18",  // solvedate
      "forcedisplay[4]": "12",  // status (1=new,2=assigned,3=planned,4=pending,5=solved,6=closed)
      "forcedisplay[5]": "3",   // priority
      "forcedisplay[6]": "45",  // time_to_resolve (SLA)
    });

    const data = Array.isArray(tickets) ? tickets : (tickets.data || []);

    const total    = data.length;
    const solved   = data.filter(t => [5,6].includes(parseInt(t["12"]))).length;
    const open     = data.filter(t => [1,2,3].includes(parseInt(t["12"]))).length;
    const pending  = data.filter(t => parseInt(t["12"]) === 4).length;

    // Temps moyen de résolution (en heures)
    const resolved = data.filter(t => t["18"] && t["15"]);
    let avgResolution = 0;
    if (resolved.length) {
      const totalHours = resolved.reduce((acc, t) => {
        const created = new Date(t["15"]).getTime();
        const solved  = new Date(t["18"]).getTime();
        return acc + (solved - created) / (1000 * 3600);
      }, 0);
      avgResolution = Math.round((totalHours / resolved.length) * 10) / 10;
    }

    // SLA compliance — tickets résolus dans le délai
    const withSLA  = data.filter(t => t["45"]);
    const slaOk    = withSLA.filter(t => {
      if (!t["18"] || !t["45"]) return false;
      return new Date(t["18"]) <= new Date(t["45"]);
    }).length;
    const slaRate  = withSLA.length > 0 ? Math.round((slaOk / withSLA.length) * 100) : 100;

    // Par priorité
    const byPriority = { critical:0, high:0, medium:0, low:0, verylow:0 };
    data.forEach(t => {
      const p = parseInt(t["3"]);
      if (p === 5) byPriority.critical++;
      else if (p === 4) byPriority.high++;
      else if (p === 3) byPriority.medium++;
      else if (p === 2) byPriority.low++;
      else byPriority.verylow++;
    });

    return { total, solved, open, pending, avgResolution, slaRate, slaOk, withSLA: withSLA.length, byPriority };
  }

  // Tickets du mois courant uniquement
  async getCurrentMonthStats() {
    const now   = new Date();
    const from  = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split("T")[0];
    const tickets = await this._get("/Ticket", {
      range: "0-200",
      "criteria[0][field]": "15",
      "criteria[0][searchtype]": "morethan",
      "criteria[0][value]": from,
      "forcedisplay[0]": "12",
      "forcedisplay[1]": "3",
      "forcedisplay[2]": "18",
      "forcedisplay[3]": "15",
      "forcedisplay[4]": "45",
    });
    const data = Array.isArray(tickets) ? tickets : (tickets.data || []);
    const solved = data.filter(t => [5,6].includes(parseInt(t["12"]))).length;
    return { total: data.length, solved, open: data.length - solved };
  }

  async getKPIs() {
    try {
      const [stats, monthly] = await Promise.all([
        this.getTicketsStats(3),
        this.getCurrentMonthStats(),
      ]);
      return {
        source: "glpi",
        timestamp: new Date().toISOString(),
        stats,
        monthly,
        kpis: {
          avgResolutionHours: stats.avgResolution,
          slaComplianceRate:  stats.slaRate,
          openTickets:        stats.open,
          monthlyTickets:     monthly.total,
        },
      };
    } catch(e) {
      return { source: "glpi", error: e.message, timestamp: new Date().toISOString() };
    }
  }
}

module.exports = GLPIConnector;
