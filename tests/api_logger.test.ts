import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import {
  getRequestLogContext,
  loggerMiddleware,
  trackController,
} from "../src/middleware/logger.middleware";
import { verifyUser } from "../src/middleware/verifyUser.middleware";
import { errorHandler } from "../src/middleware/error.middleware";
import { UserModel } from "../src/models/user.model";

async function requestJson(
  url: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: any;
  } = {},
) {
  const res = await fetch(url, {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {
    // keep raw text
  }

  return {
    status: res.status,
    requestIdHeader: res.headers.get("x-request-id"),
    body,
  };
}

test("Backend Pino logger middleware, auth, controller tracking, and concurrent context isolation", async () => {
  process.env.JWT_SECRET = "test-secret";

  const originalFindById = UserModel.findById;
  (UserModel as any).findById = (id: string) => ({
    select: () => ({
      lean: async () => ({
        _id: new mongoose.Types.ObjectId(id),
        name: "TestUser",
        email: `${id}@example.com`,
      }),
    }),
  });

  const controller = trackController("userController", {
    async getUser(req: any, res: any) {
      const delayMs = Number(req.query.delay || 5);
      await new Promise((r) => setTimeout(r, delayMs));
      const ctx = getRequestLogContext();
      res.status(200).json({
        success: true,
        data: {
          requestId: ctx?.requestId,
          userId: ctx?.userId,
          controller: ctx?.controller,
        },
      });
    },
    async mutate(req: any, res: any) {
      const ctx = getRequestLogContext();
      res.status(200).json({
        success: true,
        method: req.method,
        userId: ctx?.userId,
        controller: ctx?.controller,
      });
    },
    async fail() {
      throw Object.assign(new Error("Synthetic failure"), { status: 400 });
    },
  });

  const app = express();
  app.use(loggerMiddleware);
  app.use(express.json());
  app.get("/api/users/:id", verifyUser, controller.getUser);
  app.post("/api/users", verifyUser, controller.mutate);
  app.patch("/api/users/:id", verifyUser, controller.mutate);
  app.delete("/api/users/:id", verifyUser, controller.mutate);
  app.get("/api/fail", verifyUser, controller.fail);
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const userA = "6ae8f510a4f6a34f1d2884a1";
    const userB = "6ae8f510a4f6a34f1d2884b2";
    const tokenA = jwt.sign({ userId: userA }, process.env.JWT_SECRET);
    const tokenB = jwt.sign({ userId: userB }, process.env.JWT_SECRET);

    const unauth = await requestJson(`${baseUrl}/api/users/${userA}`);
    assert.equal(unauth.status, 401);

    const [resA, resB] = await Promise.all([
      requestJson(`${baseUrl}/api/users/${userA}?delay=35`, {
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "X-Request-Id": "req-a",
          "X-Client-Screen": "ChatScreen",
          "X-Client-Function": "loadChatUser",
        },
      }),
      requestJson(`${baseUrl}/api/users/${userB}?delay=5`, {
        headers: {
          Authorization: `Bearer ${tokenB}`,
          "X-Request-Id": "req-b",
        },
      }),
    ]);

    assert.equal(resA.status, 200);
    assert.equal(resA.requestIdHeader, "req-a");
    assert.equal(resA.body.data.userId, userA);
    assert.equal(resA.body.data.controller, "userController.getUser");

    assert.equal(resB.status, 200);
    assert.equal(resB.requestIdHeader, "req-b");
    assert.equal(resB.body.data.userId, userB);

    for (const method of ["POST", "PATCH", "DELETE"]) {
      const path = method === "POST" ? "/api/users" : `/api/users/${userA}`;
      const res = await requestJson(`${baseUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${tokenA}` },
        body: { ok: true },
      });
      assert.equal(res.status, 200);
      assert.equal(res.body.method, method);
      assert.equal(res.body.controller, "userController.mutate");
    }

    const errRes = await requestJson(`${baseUrl}/api/fail`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(errRes.status, 400);
    assert.equal(errRes.body.success, false);
    assert.equal(errRes.body.message, "Synthetic failure");
  } finally {
    (UserModel as any).findById = originalFindById;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
