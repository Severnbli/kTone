import { createRoomServer, roomOrigin } from './server.js';

const origin = roomOrigin(process.env.VITE_SITE_URL);
const local = origin === 'http://localhost:5173';
const { server, close } = createRoomServer(origin);
server.listen(8787, local && !process.env.KTONE_CONTAINER ? '127.0.0.1' : '0.0.0.0');
process.once('SIGTERM', close);
