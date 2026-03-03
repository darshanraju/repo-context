import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { detectMessageQueueServices } from "./message-queue.js";

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "mq-detector-"));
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

describe("detectMessageQueueServices", () => {
  it("detects RabbitMQ (amqplib) publisher", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "publisher.ts",
      `
import amqp from 'amqplib';

const conn = await amqp.connect('amqp://localhost');
const channel = await conn.createChannel();
await channel.assertQueue('order-events');
channel.sendToQueue('order-events', Buffer.from(JSON.stringify(order)));
`
    );

    const results = detectMessageQueueServices([file]);

    assert.ok(results.length > 0, "Should detect at least one MQ service");
    assert.ok(
      results.some((r) => r.name === "order-events" && r.role === "publisher"),
      "Should detect order-events queue as publisher"
    );
    assert.ok(
      results.every((r) => r.type === "message-queue"),
      "All should have type message-queue"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects RabbitMQ (amqplib) consumer", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "consumer.ts",
      `
import amqp from 'amqplib';

const conn = await amqp.connect('amqp://localhost');
const channel = await conn.createChannel();
await channel.assertQueue('user-notifications');
channel.consume('user-notifications', (msg) => {
  console.log(msg.content.toString());
});
`
    );

    const results = detectMessageQueueServices([file]);

    assert.ok(results.length > 0, "Should detect MQ consumer");
    assert.ok(
      results.some((r) => r.name === "user-notifications" && r.role === "consumer"),
      "Should detect user-notifications as consumer"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects Kafka (kafkajs) producer and consumer", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "kafka-worker.ts",
      `
import { Kafka } from 'kafkajs';

const kafka = new Kafka({ brokers: ['localhost:9092'] });
const producer = kafka.producer();
await producer.send({ topic: 'payment-processed', messages: [{ value: 'done' }] });

const consumer = kafka.consumer({ groupId: 'my-group' });
await consumer.subscribe({ topic: 'order-created' });
`
    );

    const results = detectMessageQueueServices([file]);

    assert.ok(
      results.some((r) => r.name === "payment-processed" && r.role === "publisher"),
      "Should detect Kafka producer topic"
    );
    assert.ok(
      results.some((r) => r.name === "order-created" && r.role === "consumer"),
      "Should detect Kafka consumer topic"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects Redis pub/sub", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "redis-pubsub.ts",
      `
import Redis from 'ioredis';

const redis = new Redis();
redis.publish('chat-messages', JSON.stringify(msg));
redis.subscribe('system-alerts');
`
    );

    const results = detectMessageQueueServices([file]);

    assert.ok(
      results.some((r) => r.name === "chat-messages" && r.role === "publisher"),
      "Should detect Redis publish channel"
    );
    assert.ok(
      results.some((r) => r.name === "system-alerts" && r.role === "consumer"),
      "Should detect Redis subscribe channel"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects AWS SQS usage", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "sqs-handler.ts",
      `
import { SQSClient, SendMessageCommand, ReceiveMessageCommand } from '@aws-sdk/client-sqs';

const client = new SQSClient({});
await client.send(new SendMessageCommand({
  QueueUrl: 'https://sqs.us-east-1.amazonaws.com/123456789/email-queue',
  MessageBody: 'hello',
}));
await client.send(new ReceiveMessageCommand({
  QueueUrl: 'https://sqs.us-east-1.amazonaws.com/123456789/task-queue',
}));
`
    );

    const results = detectMessageQueueServices([file]);

    assert.ok(
      results.some((r) => r.name === "email-queue" && r.role === "publisher"),
      "Should detect SQS send queue"
    );
    assert.ok(
      results.some((r) => r.name === "task-queue" && r.role === "consumer"),
      "Should detect SQS receive queue"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects AWS SNS usage", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "sns-publisher.ts",
      `
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';

const client = new SNSClient({});
await client.send(new PublishCommand({
  TopicArn: 'arn:aws:sns:us-east-1:123456789:order-notifications',
  Message: 'new order',
}));
`
    );

    const results = detectMessageQueueServices([file]);

    assert.ok(
      results.some((r) => r.name === "order-notifications" && r.role === "publisher"),
      "Should detect SNS topic"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects NATS usage", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "nats-service.ts",
      `
import { connect } from 'nats';

const nc = await connect({ servers: 'localhost:4222' });
nc.publish('audit-log', JSON.stringify(event));
const sub = nc.subscribe('inventory-updates');
`
    );

    const results = detectMessageQueueServices([file]);

    assert.ok(
      results.some((r) => r.name === "audit-log" && r.role === "publisher"),
      "Should detect NATS publish subject"
    );
    assert.ok(
      results.some((r) => r.name === "inventory-updates" && r.role === "consumer"),
      "Should detect NATS subscribe subject"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects BullMQ / Bull queue usage", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "bull-worker.ts",
      `
import { Queue, Worker } from 'bullmq';

const emailQueue = new Queue('email-sending');
await emailQueue.add('send', { to: 'user@example.com' });

const worker = new Worker('pdf-generation', async (job) => {
  console.log(job.data);
});
`
    );

    const results = detectMessageQueueServices([file]);

    assert.ok(
      results.some((r) => r.name === "email-sending" && r.role === "publisher"),
      "Should detect BullMQ Queue as publisher"
    );
    assert.ok(
      results.some((r) => r.name === "pdf-generation" && r.role === "consumer"),
      "Should detect BullMQ Worker as consumer"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("deduplicates same queue from same source", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "multi.ts",
      `
channel.sendToQueue('events', Buffer.from('a'));
channel.sendToQueue('events', Buffer.from('b'));
channel.sendToQueue('events', Buffer.from('c'));
`
    );

    const results = detectMessageQueueServices([file]);

    assert.equal(
      results.filter((r) => r.name === "events" && r.role === "publisher").length,
      1,
      "Should deduplicate same queue+role from same source"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("returns empty array for files with no MQ usage", () => {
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

    const results = detectMessageQueueServices([file]);

    assert.equal(results.length, 0, "Should return empty array");

    fs.rmSync(dir, { recursive: true });
  });

  it("handles unreadable files gracefully", () => {
    const results = detectMessageQueueServices(["/nonexistent/file.ts"]);
    assert.equal(results.length, 0, "Should return empty for unreadable files");
  });

  it("only scans appropriate file types", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "data.json",
      `{ "queue": "channel.sendToQueue('events', data)" }`
    );

    const results = detectMessageQueueServices([file]);

    assert.equal(results.length, 0, "Should skip non-source files");

    fs.rmSync(dir, { recursive: true });
  });

  it("detects Python Celery task usage", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "tasks.py",
      `
from celery import Celery

app = Celery('tasks', broker='redis://localhost:6379')

@app.task
def process_payment(order_id):
    pass

result = process_payment.delay(123)
send_task('email-notifications', args=[user_id])
`
    );

    const results = detectMessageQueueServices([file]);

    assert.ok(
      results.some((r) => r.name === "process-payment"),
      "Should detect Celery task name"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects RabbitMQ exchange publish", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "exchange-pub.ts",
      `
import amqp from 'amqplib';

const channel = await conn.createChannel();
await channel.assertExchange('logs-exchange', 'fanout');
channel.publish('logs-exchange', '', Buffer.from('log entry'));
`
    );

    const results = detectMessageQueueServices([file]);

    assert.ok(
      results.some((r) => r.name === "logs-exchange" && r.role === "publisher"),
      "Should detect RabbitMQ exchange publish"
    );

    fs.rmSync(dir, { recursive: true });
  });
});
