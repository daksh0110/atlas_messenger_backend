import { Request, Response, NextFunction } from "express";
import { getRequestLogContext, logger } from "./logger.middleware";

export const errorHandler = (
  err: any,
  req: Request,
  res: Response,
  _next: NextFunction,
) => {
  const status = err?.status || err?.statusCode || 500;
  const message = err?.message || "Internal Server Error";
  const ctx = getRequestLogContext();

  logger.error(
    {
      requestId: ctx?.requestId,
      userId: ctx?.userId ?? null,
      controller: ctx?.controller ?? null,
      method: req.method,
      endpoint: req.originalUrl?.split("?")[0],
      statusCode: status,
      error: message,
    },
    `Request error: ${req.method} ${req.originalUrl?.split("?")[0]} -> ${status}`,
  );

  return res.status(status).json({
    success: false,
    message,
  });
};
