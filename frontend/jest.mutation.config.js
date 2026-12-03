// frontend/jest.mutation.config.js

// Used only by Stryker. The node project of jest.config.js, as a single-project config.
const base = require("./jest.config.js");

module.exports = async () => {
  const config = await base();
  const node = config.projects.find((p) => p.displayName === "node");
  return { ...node };
};