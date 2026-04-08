// connectors/external-apps.js
// Connecteurs HTTP vers les apps Railway déjà déployées

const axios = require("axios");

class SatisfactionConnector {
  constructor(config) {
    this.url = config.url; // URL Railway satisfaction app
  }
  async getKPIs(year = new Date().getFullYear()) {
    try {
      const { data } = await axios.get(`${this.url}/api/stats`, {
        params: { year },
        timeout: 8000,
      });
      return {
        source: "satisfaction",
        timestamp: new Date().toISOString(),
        data,
        kpis: {
          globalSatisfaction: data.globalAvg || 0,
          totalResponses:     data.totalResponses || 0,
          q1Avg: data.quarters?.Q1?.avg || 0,
          q2Avg: data.quarters?.Q2?.avg || 0,
          q3Avg: data.quarters?.Q3?.avg || 0,
          q4Avg: data.quarters?.Q4?.avg || 0,
        },
      };
    } catch(e) {
      return { source: "satisfaction", error: e.message, timestamp: new Date().toISOString() };
    }
  }
}

class BudgetConnector {
  constructor(config) {
    this.url    = config.url;    // URL Railway budget app
    this.apiKey = config.apiKey; // KPI_API_KEY
  }
  async getKPIs(year = new Date().getFullYear()) {
    try {
      const { data } = await axios.get(`${this.url}/api/kpi`, {
        params: { year },
        headers: { "x-api-key": this.apiKey },
        timeout: 8000,
      });
      return {
        source: "budget",
        timestamp: new Date().toISOString(),
        data,
        kpis: {
          consumptionPct:  data.consumptionPct || 0,
          totalBudget:     data.totalBudget || 0,
          totalSpent:      data.totalSpent || 0,
          remaining:       data.remaining || 0,
          opexConsumed:    data.opex?.allocated > 0 ? Math.round((data.opex.spent/data.opex.allocated)*100) : 0,
          capexConsumed:   data.capex?.allocated > 0 ? Math.round((data.capex.spent/data.capex.allocated)*100) : 0,
        },
      };
    } catch(e) {
      return { source: "budget", error: e.message, timestamp: new Date().toISOString() };
    }
  }
}

module.exports = { SatisfactionConnector, BudgetConnector };
