// Runs once when the server starts: connect to the price oracle so candles are recorded from boot,
// not from the first visitor. (The check must wrap the import so the edge build leaves it out.)
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { oracle } = await import("./lib/oracle");
    oracle();
  }
}
