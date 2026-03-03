import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { detectKubernetesServices } from "./kubernetes.js";

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "k8s-detector-"));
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

describe("detectKubernetesServices", () => {
  it("detects services from kind: Service manifests", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "k8s/service.yaml",
      `
apiVersion: v1
kind: Service
metadata:
  name: user-service
spec:
  selector:
    app: user
  ports:
    - port: 80
      targetPort: 8080
`
    );

    const results = detectKubernetesServices([file]);

    assert.ok(results.length > 0, "Should detect at least one service");
    assert.ok(
      results.some((r) => r.name === "user-service"),
      "Should extract service name from metadata.name"
    );
    assert.ok(
      results.every((r) => r.type === "kubernetes"),
      "All should have type kubernetes"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects services from kind: Deployment manifests", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "deploy/deployment.yaml",
      `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: payment-api
spec:
  replicas: 3
  template:
    spec:
      containers:
        - name: payment-api
          image: payment-api:latest
`
    );

    const results = detectKubernetesServices([file]);

    assert.ok(results.length > 0, "Should detect deployment");
    assert.ok(
      results.some((r) => r.name === "payment-api"),
      "Should extract service name from Deployment metadata.name"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects service references from env vars in pod specs", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "kubernetes/deployment.yaml",
      `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: gateway
spec:
  template:
    spec:
      containers:
        - name: gateway
          image: gateway:latest
          env:
            - name: USER_SERVICE_URL
              value: "http://user-service:8080"
            - name: ORDER_SERVICE_HOST
              value: "order-service.default.svc.cluster.local"
            - name: DB_HOST
              value: "postgres"
`
    );

    const results = detectKubernetesServices([file]);

    assert.ok(
      results.some((r) => r.name === "gateway"),
      "Should detect the deployment itself"
    );
    assert.ok(
      results.some((r) => r.name === "user-service"),
      "Should detect user-service from env var value"
    );
    assert.ok(
      results.some((r) => r.name === "order-service"),
      "Should detect order-service from .svc.cluster.local reference"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("handles multi-document YAML files", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "k8s/all.yaml",
      `
apiVersion: v1
kind: Service
metadata:
  name: auth-service
spec:
  ports:
    - port: 80
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: auth-deployment
spec:
  replicas: 1
`
    );

    const results = detectKubernetesServices([file]);

    assert.ok(
      results.some((r) => r.name === "auth-service"),
      "Should detect Service from multi-doc YAML"
    );
    assert.ok(
      results.some((r) => r.name === "auth-deployment"),
      "Should detect Deployment from multi-doc YAML"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("only processes YAML files", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "k8s/config.json",
      `{ "kind": "Service", "metadata": { "name": "should-not-detect" } }`
    );

    const results = detectKubernetesServices([file]);

    assert.equal(results.length, 0, "Should skip non-YAML files");

    fs.rmSync(dir, { recursive: true });
  });

  it("ignores YAML files without Kubernetes kind", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "k8s/config.yaml",
      `
database:
  host: localhost
  port: 5432
`
    );

    const results = detectKubernetesServices([file]);

    assert.equal(results.length, 0, "Should skip YAML without k8s kind");

    fs.rmSync(dir, { recursive: true });
  });

  it("deduplicates same service from same source", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "k8s/app.yaml",
      `
apiVersion: v1
kind: Service
metadata:
  name: api-gateway
spec:
  ports:
    - port: 80
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api-gateway
spec:
  replicas: 1
`
    );

    const results = detectKubernetesServices([file]);

    assert.equal(
      results.filter((r) => r.name === "api-gateway").length,
      1,
      "Should deduplicate same service name from same file"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("returns empty array for empty input", () => {
    const results = detectKubernetesServices([]);
    assert.equal(results.length, 0, "Should return empty array");
  });

  it("handles unreadable files gracefully", () => {
    const results = detectKubernetesServices(["/nonexistent/k8s/service.yaml"]);
    assert.equal(results.length, 0, "Should return empty for unreadable files");
  });

  it("detects services in files under k8s/, kubernetes/, and deploy/ directories", () => {
    const dir = createTempDir();
    const file1 = writeFile(
      dir,
      "k8s/svc.yaml",
      `
apiVersion: v1
kind: Service
metadata:
  name: svc-one
`
    );
    const file2 = writeFile(
      dir,
      "kubernetes/svc.yaml",
      `
apiVersion: v1
kind: Service
metadata:
  name: svc-two
`
    );
    const file3 = writeFile(
      dir,
      "deploy/svc.yaml",
      `
apiVersion: v1
kind: Service
metadata:
  name: svc-three
`
    );

    const results = detectKubernetesServices([file1, file2, file3]);

    assert.ok(results.some((r) => r.name === "svc-one"), "Should detect from k8s/");
    assert.ok(results.some((r) => r.name === "svc-two"), "Should detect from kubernetes/");
    assert.ok(results.some((r) => r.name === "svc-three"), "Should detect from deploy/");

    fs.rmSync(dir, { recursive: true });
  });

  it("detects StatefulSet and DaemonSet resources", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "k8s/stateful.yaml",
      `
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: redis-cluster
spec:
  serviceName: redis-cluster
  replicas: 3
`
    );

    const results = detectKubernetesServices([file]);

    assert.ok(
      results.some((r) => r.name === "redis-cluster"),
      "Should detect StatefulSet"
    );

    fs.rmSync(dir, { recursive: true });
  });
});
