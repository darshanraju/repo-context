import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { detectGrpcServices } from "./grpc.js";

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "grpc-detector-"));
}

function writeFile(dir: string, name: string, content: string): string {
  const filePath = path.join(dir, name);
  const fileDir = path.dirname(filePath);
  if (!fs.existsSync(fileDir)) {
    fs.mkdirSync(fileDir, { recursive: true });
  }
  fs.writeFileSync(filePath, content);
  return filePath;
}

describe("detectGrpcServices", () => {
  it("detects service definitions in .proto files", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "user.proto",
      `
syntax = "proto3";
package myapp.users;

service UserService {
  rpc GetUser (GetUserRequest) returns (GetUserResponse);
  rpc ListUsers (ListUsersRequest) returns (ListUsersResponse);
}
`
    );

    const results = detectGrpcServices([file]);

    assert.ok(results.length > 0, "Should detect at least one service");
    assert.ok(
      results.some((r) => r.name === "user"),
      "Should extract normalized service name 'user' from UserService"
    );
    assert.ok(
      results.every((r) => r.type === "grpc"),
      "All should have type grpc"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects package names in .proto files", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "payments.proto",
      `
syntax = "proto3";
package billing.payments;

message ChargeRequest {
  string amount = 1;
}
`
    );

    const results = detectGrpcServices([file]);

    assert.ok(results.length > 0, "Should detect package name as service");
    assert.ok(
      results.some((r) => r.name === "payments"),
      "Should use last segment of package name"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects import statements in .proto files", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "gateway.proto",
      `
syntax = "proto3";
package gateway;

import "common/auth_service.proto";
import public "billing/invoice.proto";

service GatewayService {
  rpc Route (RouteRequest) returns (RouteResponse);
}
`
    );

    const results = detectGrpcServices([file]);

    assert.ok(
      results.some((r) => r.name === "auth"),
      "Should extract service from imported proto filename (auth_service -> auth)"
    );
    assert.ok(
      results.some((r) => r.name === "invoice"),
      "Should extract service from public import"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects gRPC client instantiations in TypeScript/JavaScript", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "client.ts",
      `
import { UserServiceClient } from './generated/user_pb';
import { PaymentServiceClient } from './generated/payment_pb';

const userClient = new UserServiceClient('localhost:50051');
const paymentClient = new PaymentServiceClient('localhost:50052');
`
    );

    const results = detectGrpcServices([file]);

    assert.ok(results.length >= 2, "Should detect both client instantiations");
    assert.ok(
      results.some((r) => r.name === "user"),
      "Should detect UserServiceClient"
    );
    assert.ok(
      results.some((r) => r.name === "payment"),
      "Should detect PaymentServiceClient"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects Python gRPC stubs", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "client.py",
      `
import grpc
from generated import user_pb2_grpc

channel = grpc.insecure_channel('localhost:50051')
stub = UserServiceStub(channel)
response = stub.GetUser(request)
`
    );

    const results = detectGrpcServices([file]);

    assert.ok(results.length > 0, "Should detect Python gRPC stub");
    assert.ok(
      results.some((r) => r.name === "user"),
      "Should extract service name from UserServiceStub"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects Go gRPC client patterns", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "main.go",
      `
package main

import (
    pb "myapp/proto"
    "google.golang.org/grpc"
)

func main() {
    conn, _ := grpc.Dial("localhost:50051")
    client := pb.NewOrderServiceClient(conn)
    resp, _ := client.GetOrder(ctx, req)
}
`
    );

    const results = detectGrpcServices([file]);

    assert.ok(results.length > 0, "Should detect Go gRPC client");
    assert.ok(
      results.some((r) => r.name === "order"),
      "Should extract service name from NewOrderServiceClient"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("deduplicates same service from same source", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "multi.ts",
      `
const client1 = new UserServiceClient('localhost:50051');
const client2 = new UserServiceClient('localhost:50052');
`
    );

    const results = detectGrpcServices([file]);

    assert.equal(
      results.filter((r) => r.name === "user").length,
      1,
      "Should deduplicate same service from same source"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("returns empty array for files with no gRPC usage", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "utils.ts",
      `
export function add(a: number, b: number): number {
  return a + b;
}
`
    );

    const results = detectGrpcServices([file]);

    assert.equal(results.length, 0, "Should return empty array");

    fs.rmSync(dir, { recursive: true });
  });

  it("handles unreadable files gracefully", () => {
    const results = detectGrpcServices(["/nonexistent/file.ts"]);
    assert.equal(results.length, 0, "Should return empty for unreadable files");
  });

  it("only scans appropriate file types for client patterns", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "data.json",
      `{ "client": "new UserServiceClient()" }`
    );

    const results = detectGrpcServices([file]);

    assert.equal(results.length, 0, "Should skip non-source files for client patterns");

    fs.rmSync(dir, { recursive: true });
  });

  it("handles multiple services in a single proto file", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "api.proto",
      `
syntax = "proto3";
package myapp.api;

service AuthService {
  rpc Login (LoginRequest) returns (LoginResponse);
}

service NotificationService {
  rpc SendNotification (NotifyRequest) returns (NotifyResponse);
}
`
    );

    const results = detectGrpcServices([file]);

    assert.ok(
      results.some((r) => r.name === "auth"),
      "Should detect AuthService"
    );
    assert.ok(
      results.some((r) => r.name === "notification"),
      "Should detect NotificationService"
    );

    fs.rmSync(dir, { recursive: true });
  });
});
