import dotenv from "dotenv";
dotenv.config();
import { connectDB } from "./config/db";
import socketConnection, { server } from "./socket/socket.connection";
import { logger } from "./middleware/logger.middleware";

const PORT = process.env.PORT || 5000;

connectDB();
socketConnection();

server.listen(PORT, () => {
  logger.info({ port: PORT }, `Server running on port ${PORT}`);
});
