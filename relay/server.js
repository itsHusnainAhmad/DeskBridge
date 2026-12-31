// Optional internet relay. It only introduces two computers to each other;
// screen, input and files never pass through it.
const { createSignalServer } = require('../src/signal');
const port = Number(process.env.PORT) || 8080;
createSignalServer({ relay: true }).listen(port, () => console.log(`DeskBridge relay on port ${port}`));
