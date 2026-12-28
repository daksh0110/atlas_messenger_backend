import crypto from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { NextFunction, Request, Response } from "express";
import pino from "pino";

interface RequestLogContext {
  requestId: string;
  userId?: string;
  controller?: string;
}

const requestStorage = new AsyncLocalStorage<RequestLogContext>();

export const logger = pino({
  level:
    process.env.LOG_LEVEL ||
    (process.env.NODE_ENV === "production" ? "info" : "debug"),
  redact: {
    paths: [
      "req.headers.authorization",
      "headers.authorization",
      "*.password",
      "*.new_password",
      "*.token",
      "*.accessToken",
      "*.refreshToken",
      "*.reset_token",
      "*.verification_token",
      "*.otp",
      "*.fcm_token",
    ],
    censor: "[REDACTED]",
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});

export function getRequestLogContext(): RequestLogContext | undefined {
  return requestStorage.getStore();
}

export function setRequestUserId(userId: string): void {
  const ctx = requestStorage.getStore();
  if (ctx) {
    ctx.userId = userId;
  }
}

export function setRequestController(controllerName: string): void {
  const ctx = requestStorage.getStore();
  if (ctx) {
    ctx.controller = controllerName;
  }
}

/**
 * Lightweight wrapper for controller exports so every request log includes
 * the controller function handling the route (e.g. `userController.getUserById`).
 */
export function trackController<T extends Record<string, any>>(
  controllerName: string,
  controller: T,
): T {
  const wrapped: Record<string, any> = {};
  for (const [methodName, fn] of Object.entries(controller)) {
    if (typeof fn !== "function") {
      wrapped[methodName] = fn;
      continue;
    }
    const fullName = `${controllerName}.${methodName}`;
    wrapped[methodName] = function (req: Request, res: Response, next: NextFunction) {
      setRequestController(fullName);
      return fn.call(this, req, res, next);
    };
  }
  return wrapped as T;
}

export const loggerMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const requestId = req.header("x-request-id")?.trim() || crypto.randomUUID();
  const startNs = process.hrtime.bigint();
  const endpoint = (req.originalUrl || req.url || "/").split("?")[0];
  const flutterScreen = req.header("x-client-screen")?.trim();
  const flutterFunction = req.header("x-client-function")?.trim();

  const ctx: RequestLogContext = { requestId };
  res.setHeader("X-Request-Id", requestId);

  let logged = false;
  const emitLog = (clientDisconnected: boolean) => {
    if (logged) return;
    logged = true;

    const durationMs = Number((process.hrtime.bigint() - startNs) / 1_000_000n);
    const statusCode =
      clientDisconnected && !res.headersSent ? 499 : res.statusCode;

    const payload = {
      requestId: ctx.requestId,
      userId: ctx.userId ?? null,
      method: req.method,
      endpoint,
      statusCode,
      durationMs,
      controller: ctx.controller ?? null,
      ...(flutterScreen ? { flutterScreen } : {}),
      ...(flutterFunction ? { flutterFunction } : {}),
      ...(clientDisconnected ? { clientDisconnected: true } : {}),
    };

    const msg = `${req.method} ${endpoint} ${statusCode} (${durationMs}ms)`;
    if (statusCode >= 500) {
      logger.error(payload, msg);
    } else if (statusCode >= 400 || clientDisconnected) {
      logger.warn(payload, msg);
    } else {
      logger.info(payload, msg);
    }
  };

  requestStorage.run(ctx, () => {
    res.on("finish", () => emitLog(false));
    res.on("close", () => {
      if (!res.writableEnded) {
        emitLog(true);
      }
    });
    next();
  });
};
