import { createRoomServer } from './server.js';

const origin = process.env.KTONE_ORIGIN;
if (!origin || new URL(origin).origin !== origin || !origin.startsWith('https://')) {
  throw new Error('Set KTONE_ORIGIN to the HTTPS origin of the web app');
}
const { server, close } = createRoomServer(origin);
server.listen(8787, '0.0.0.0');
process.once('SIGTERM', close);
