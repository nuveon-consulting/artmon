import assert from "node:assert/strict";
import test from "node:test";
import { renderReport } from "../src/views/charts.js";
import type { HistoryCharts } from "../electron/types.js";

function emptyCharts(): HistoryCharts {
  return {
    unitPrices: [],
    unitPriceTrends: [],
    cpiAdjustedUnitPrices: [],
    cpiAdjustedTrends: [],
    cpiBenchmarks: [],
    rbaAdjustedUnitPrices: [],
    rbaAdjustedTrends: [],
    rbaBenchmarks: [],
    fees: [],
    contributions: [],
    tax: [],
    withdrawals: [],
    contributionEarnings: { contributions: [], earnings: [], stacked: [], prior: [], total: [] },
    reconstructedEarnings: [],
    cpiAdjustedEarnings: [],
    cpiAdjustedEarningsTrends: [],
    cpiPortfolioValue: [],
    cpiAdjustedPortfolioValue: [],
    cpiAdjustedPortfolioTrends: [],
    rbaAdjustedEarnings: [],
    rbaAdjustedEarningsTrends: [],
  };
}

function pathXs(html: string, className: string): number[] {
  const match = html.match(new RegExp(`<path class="chart-line ${className}" d="([^"]*)"`));
  if (!match) {
    return [];
  }
  return [...match[1].matchAll(/[ML] ([0-9.]+)/g)].map((item) => Number(item[1]));
}

function areaXs(html: string, className: string): number[] {
  const match = html.match(new RegExp(`<path class="chart-area ${className}" d="([^"]*)"`));
  if (!match) {
    return [];
  }
  return [...match[1].matchAll(/[ML] ([0-9.]+)/g)].map((item) => Number(item[1]));
}

test("draws contribution-earnings lines only across dates that have that series", () => {
  const charts = emptyCharts();
  charts.contributionEarnings = {
    earnings: [
      { date: "2026-12-01", amount: "0" },
      { date: "2026-12-10", amount: "100" },
      { date: "2026-12-23", amount: "200" },
    ],
    contributions: [
      { date: "2026-12-10", amount: "500" },
      { date: "2026-12-23", amount: "500" },
    ],
    stacked: [
      { date: "2026-12-01", amount: "100000" },
      { date: "2026-12-10", amount: "100500" },
      { date: "2026-12-23", amount: "100500" },
    ],
    prior: [
      { date: "2026-12-01", amount: "100000" },
      { date: "2026-12-10", amount: "100000" },
      { date: "2026-12-23", amount: "100000" },
    ],
    total: [
      { date: "2026-12-01", amount: "100000" },
      { date: "2026-12-10", amount: "100600" },
      { date: "2026-12-23", amount: "110000" },
    ],
  };
  const html = renderReport(charts, "contribution-earnings", { fromDate: "2026-12-01", toDate: "2026-12-31" });
  const earningsXs = pathXs(html, "swatch-earn");
  const contributionXs = pathXs(html, "swatch-contrib");
  assert.equal(earningsXs.length, 3);
  assert.equal(contributionXs.length, 2);
  assert.ok(contributionXs[0] > earningsXs[0]);
  assert.ok(earningsXs[earningsXs.length - 1] < 720);
  assert.match(html, /Earnings/);
  assert.match(html, /Contributions/);
});

test("omits the contributions line when there is no contributions data", () => {
  const charts = emptyCharts();
  charts.contributionEarnings = {
    earnings: [
      { date: "2026-12-01", amount: "0" },
      { date: "2026-12-23", amount: "200" },
    ],
    contributions: [],
    stacked: [
      { date: "2026-12-01", amount: "100000" },
      { date: "2026-12-23", amount: "100000" },
    ],
    prior: [
      { date: "2026-12-01", amount: "100000" },
      { date: "2026-12-23", amount: "100000" },
    ],
    total: [
      { date: "2026-12-01", amount: "100000" },
      { date: "2026-12-23", amount: "110000" },
    ],
  };
  const html = renderReport(charts, "contribution-earnings", { fromDate: "2026-12-01", toDate: "2026-12-31" });
  assert.equal(pathXs(html, "swatch-contrib").length, 0);
  assert.equal(pathXs(html, "swatch-earn").length, 2);
  assert.doesNotMatch(html, /swatch-contrib/);
});

test("draws contributions before reconstructed earnings start", () => {
  const charts = emptyCharts();
  charts.contributionEarnings = {
    earnings: [
      { date: "2026-12-20", amount: "0" },
      { date: "2026-12-23", amount: "200" },
    ],
    contributions: [
      { date: "2026-12-01", amount: "500" },
      { date: "2026-12-10", amount: "500" },
      { date: "2026-12-20", amount: "500" },
      { date: "2026-12-23", amount: "500" },
    ],
    stacked: [
      { date: "2026-12-20", amount: "100500" },
      { date: "2026-12-23", amount: "100500" },
    ],
    prior: [
      { date: "2026-12-20", amount: "100000" },
      { date: "2026-12-23", amount: "100000" },
    ],
    total: [
      { date: "2026-12-20", amount: "100500" },
      { date: "2026-12-23", amount: "110000" },
    ],
  };
  const html = renderReport(charts, "contribution-earnings", { fromDate: "2026-12-01", toDate: "2026-12-31" });
  const earningsXs = pathXs(html, "swatch-earn");
  const contributionXs = pathXs(html, "swatch-contrib");
  assert.equal(earningsXs.length, 2);
  assert.equal(contributionXs.length, 4);
  assert.ok(contributionXs[0] < earningsXs[0]);
  const contributionAreaXs = areaXs(html, "swatch-contrib");
  assert.ok(contributionAreaXs.length > 0);
  assert.equal(contributionAreaXs[0], contributionXs[0]);
  assert.match(html, /Contributions/);
  assert.match(html, /data-date="2026-12-01"/);
});

test("omits the prior-value segment when contribution history starts from zero", () => {
  const charts = emptyCharts();
  charts.contributionEarnings = {
    earnings: [
      { date: "2026-12-20", amount: "0" },
      { date: "2026-12-23", amount: "200" },
    ],
    contributions: [
      { date: "2026-12-01", amount: "500" },
      { date: "2026-12-20", amount: "500" },
      { date: "2026-12-23", amount: "500" },
    ],
    stacked: [
      { date: "2026-12-20", amount: "500" },
      { date: "2026-12-23", amount: "500" },
    ],
    prior: [],
    total: [
      { date: "2026-12-20", amount: "100500" },
      { date: "2026-12-23", amount: "110000" },
    ],
  };
  const html = renderReport(charts, "contribution-earnings", { fromDate: "2026-12-01", toDate: "2026-12-31" });
  assert.equal(pathXs(html, "swatch-prior").length, 0);
  assert.doesNotMatch(html, /swatch-prior/);
  assert.equal(pathXs(html, "swatch-contrib").length, 3);
  assert.equal(pathXs(html, "swatch-earn").length, 2);
  const contributionXs = pathXs(html, "swatch-contrib");
  const contributionAreaXs = areaXs(html, "swatch-contrib");
  assert.ok(contributionAreaXs.length > 0);
  assert.equal(contributionAreaXs[0], contributionXs[0]);
  assert.match(html, /Contributions/);
});

test("fills the contributions area when earnings data is missing", () => {
  const charts = emptyCharts();
  charts.contributionEarnings = {
    earnings: [],
    contributions: [
      { date: "2026-12-10", amount: "500" },
      { date: "2026-12-23", amount: "500" },
    ],
    stacked: [],
    prior: [],
    total: [],
  };
  const html = renderReport(charts, "contribution-earnings", { fromDate: "2026-12-01", toDate: "2026-12-31" });
  const contributionXs = pathXs(html, "swatch-contrib");
  const contributionAreaXs = areaXs(html, "swatch-contrib");
  assert.equal(contributionXs.length, 2);
  assert.ok(contributionAreaXs.length > 0);
  assert.equal(contributionAreaXs[0], contributionXs[0]);
  assert.equal(pathXs(html, "swatch-earn").length, 0);
});

test("draws actual and CPI-adjusted unit prices together", () => {
  const charts = emptyCharts();
  charts.unitPrices = [
    {
      name: "Balanced",
      points: [
        { date: "2026-06-30", amount: "100" },
        { date: "2026-09-30", amount: "121" },
      ],
    },
  ];
  charts.cpiAdjustedUnitPrices = [
    {
      name: "Balanced CPI-adjusted",
      points: [
        { date: "2026-06-30", amount: "100" },
        { date: "2026-09-30", amount: "110" },
      ],
    },
  ];
  const html = renderReport(charts, "cpi-adjusted", { fromDate: "2026-06-30", toDate: "2026-09-30" });
  assert.match(html, /Balanced/);
  assert.match(html, /Balanced CPI-adjusted/);
  assert.match(html, /purchasing power of the first date/);
  assert.equal(pathXs(html, "swatch-account").length, 2);
  assert.equal(pathXs(html, "swatch-cpi-price").length, 2);
});

test("draws actual and RBA-adjusted unit prices together", () => {
  const charts = emptyCharts();
  charts.unitPrices = [
    {
      name: "Balanced",
      points: [
        { date: "2026-06-30", amount: "100" },
        { date: "2026-09-30", amount: "121" },
      ],
    },
  ];
  charts.rbaAdjustedUnitPrices = [
    {
      name: "Balanced RBA-adjusted",
      points: [
        { date: "2026-06-30", amount: "100" },
        { date: "2026-09-30", amount: "110" },
      ],
    },
  ];
  const html = renderReport(charts, "rba-adjusted", { fromDate: "2026-06-30", toDate: "2026-09-30" });
  assert.match(html, /Balanced/);
  assert.match(html, /Balanced RBA-adjusted/);
  assert.match(html, /cash rate total return index of the first date/);
  assert.equal(pathXs(html, "swatch-account").length, 2);
  assert.equal(pathXs(html, "swatch-cpi-price").length, 2);
});

test("draws reconstructed earnings with CPI-adjusted earnings", () => {
  const charts = emptyCharts();
  charts.contributionEarnings.earnings = [
    { date: "2026-06-30", amount: "0" },
    { date: "2026-09-30", amount: "20000" },
  ];
  charts.reconstructedEarnings = [
    { date: "2026-06-30", amount: "0" },
    { date: "2026-07-31", amount: "5000" },
    { date: "2026-09-30", amount: "10000" },
  ];
  charts.cpiAdjustedEarnings = [
    { date: "2026-06-30", amount: "0" },
    { date: "2026-07-31", amount: "5000" },
    { date: "2026-09-30", amount: "9090.91" },
  ];
  const html = renderReport(charts, "cpi-adjusted-earnings", { fromDate: "2026-06-30", toDate: "2026-09-30" });
  assert.match(html, /CPI-adjusted earnings/);
  assert.match(html, /purchasing power of the first date/);
  assert.equal(pathXs(html, "swatch-account").length, 3);
  assert.equal(pathXs(html, "swatch-cpi-price").length, 3);
});

test("draws reconstructed earnings with RBA-adjusted earnings", () => {
  const charts = emptyCharts();
  charts.reconstructedEarnings = [
    { date: "2026-06-30", amount: "0" },
    { date: "2026-07-31", amount: "5000" },
    { date: "2026-09-30", amount: "10000" },
  ];
  charts.rbaAdjustedEarnings = [
    { date: "2026-06-30", amount: "0" },
    { date: "2026-07-31", amount: "5000" },
    { date: "2026-09-30", amount: "9090.91" },
  ];
  const html = renderReport(charts, "rba-adjusted-earnings", { fromDate: "2026-06-30", toDate: "2026-09-30" });
  assert.match(html, /RBA-adjusted earnings/);
  assert.match(html, /cash rate total return index of the first date/);
  assert.equal(pathXs(html, "swatch-account").length, 3);
  assert.equal(pathXs(html, "swatch-cpi-price").length, 3);
});

test("draws withdrawals on the fees, contributions and tax report", () => {
  const charts = emptyCharts();
  charts.fees = [{ date: "2026-12-15", amount: "-10" }];
  charts.contributions = [{ date: "2026-12-10", amount: "500" }];
  charts.tax = [{ date: "2026-12-10", amount: "-75" }];
  charts.withdrawals = [{ date: "2020-04-30", amount: "-100" }];
  const html = renderReport(charts, "movements", { fromDate: "2020-01-01", toDate: "2026-12-31" });
  assert.match(html, /Withdrawals/);
  assert.match(html, /swatch-withdraw/);
});

test("omits the earnings line when there is no earnings data", () => {
  const charts = emptyCharts();
  charts.contributionEarnings = {
    earnings: [],
    contributions: [
      { date: "2026-12-10", amount: "500" },
      { date: "2026-12-23", amount: "500" },
    ],
    stacked: [
      { date: "2026-12-10", amount: "100500" },
      { date: "2026-12-23", amount: "100500" },
    ],
    prior: [
      { date: "2026-12-10", amount: "100000" },
      { date: "2026-12-23", amount: "100000" },
    ],
    total: [
      { date: "2026-12-10", amount: "100500" },
      { date: "2026-12-23", amount: "100500" },
    ],
  };
  const html = renderReport(charts, "contribution-earnings", { fromDate: "2026-12-01", toDate: "2026-12-31" });
  assert.equal(pathXs(html, "swatch-earn").length, 0);
  assert.equal(pathXs(html, "swatch-contrib").length, 2);
});
