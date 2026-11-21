import http from "http";
import app from "./app";
import { ENV } from "./config/env";
import { initSocket } from "./socket";

export const server = http.createServer(app);

initSocket(server);

const port = ENV.PORT ? Number(ENV.PORT) : 3001;

server.listen(port, () => {
  console.log(`Server is up and running on PORT: ${port}`);
});
