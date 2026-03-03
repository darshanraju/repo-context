import fs from "node:fs";
import path from "node:path";

export interface MessageQueueService {
  name: string;
  type: "message-queue";
  role: "publisher" | "consumer";
  source: string;
}

const SOURCE_EXTS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
  ".py", ".rb", ".go", ".java", ".kt", ".rs",
  ".cs", ".php",
]);

// --- RabbitMQ (amqplib) patterns ---

// sendToQueue('queue-name', ...) -> publisher
const RABBITMQ_SEND_TO_QUEUE = /\.sendToQueue\(\s*['"]([^'"]+)['"]/g;

// channel.publish('exchange-name', ...) -> publisher
const RABBITMQ_PUBLISH = /\.publish\(\s*['"]([^'"]+)['"]/g;

// channel.consume('queue-name', ...) -> consumer
const RABBITMQ_CONSUME = /\.consume\(\s*['"]([^'"]+)['"]/g;

// --- Kafka (kafkajs) patterns ---

// producer.send({ topic: 'topic-name' }) -> publisher
const KAFKA_PRODUCER_SEND = /\.send\(\s*\{[^}]*topic:\s*['"]([^'"]+)['"]/g;

// consumer.subscribe({ topic: 'topic-name' }) -> consumer
const KAFKA_CONSUMER_SUBSCRIBE = /\.subscribe\(\s*\{[^}]*topic:\s*['"]([^'"]+)['"]/g;

// --- Redis pub/sub ---

// redis.publish('channel', ...) -> publisher
const REDIS_PUBLISH = /\.publish\(\s*['"]([^'"]+)['"]/g;

// redis.subscribe('channel') -> consumer
const REDIS_SUBSCRIBE = /\.subscribe\(\s*['"]([^'"]+)['"]/g;

// --- AWS SQS ---

// SendMessageCommand({ QueueUrl: '.../{queue-name}' }) -> publisher
const SQS_SEND = /new\s+SendMessageCommand\s*\(\s*\{[^}]*QueueUrl:\s*['"]([^'"]+)['"]/g;

// ReceiveMessageCommand({ QueueUrl: '.../{queue-name}' }) -> consumer
const SQS_RECEIVE = /new\s+ReceiveMessageCommand\s*\(\s*\{[^}]*QueueUrl:\s*['"]([^'"]+)['"]/g;

// --- AWS SNS ---

// PublishCommand({ TopicArn: 'arn:...:topic-name' }) -> publisher
const SNS_PUBLISH = /new\s+PublishCommand\s*\(\s*\{[^}]*TopicArn:\s*['"]([^'"]+)['"]/g;

// --- NATS ---

// nc.publish('subject', ...) -> publisher (handled by REDIS_PUBLISH / general .publish pattern)
// nc.subscribe('subject') -> consumer (handled by REDIS_SUBSCRIBE / general .subscribe pattern)

// --- BullMQ / Bull ---

// new Queue('queue-name') -> publisher
const BULL_QUEUE = /new\s+Queue\(\s*['"]([^'"]+)['"]/g;

// new Worker('queue-name', ...) -> consumer
const BULL_WORKER = /new\s+Worker\(\s*['"]([^'"]+)['"]/g;

// --- Celery (Python) ---

// @app.task decorator followed by def function_name -> publisher/consumer (task name)
const CELERY_TASK_DECORATOR = /@app\.task[^]*?\ndef\s+(\w+)\s*\(/g;

// send_task('task-name', ...) -> publisher
const SEND_TASK = /send_task\(\s*['"]([^'"]+)['"]/g;

interface PatternConfig {
  pattern: RegExp;
  role: "publisher" | "consumer";
  extractName: (match: RegExpExecArray) => string;
}

/**
 * Extract queue name from an SQS QueueUrl.
 * e.g., 'https://sqs.us-east-1.amazonaws.com/123456789/email-queue' -> 'email-queue'
 */
function extractSqsQueueName(url: string): string {
  const parts = url.split("/");
  return parts[parts.length - 1];
}

/**
 * Extract topic name from an SNS TopicArn.
 * e.g., 'arn:aws:sns:us-east-1:123456789:order-notifications' -> 'order-notifications'
 */
function extractSnsTopicName(arn: string): string {
  const parts = arn.split(":");
  return parts[parts.length - 1];
}

/**
 * Normalize a snake_case or camelCase name to lowercase-hyphenated.
 */
function normalizeName(name: string): string {
  return name
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replace(/_/g, "-")
    .replace(/-+/g, "-")
    .toLowerCase();
}

const PATTERNS: PatternConfig[] = [
  // RabbitMQ
  { pattern: RABBITMQ_SEND_TO_QUEUE, role: "publisher", extractName: (m) => m[1] },
  { pattern: RABBITMQ_PUBLISH, role: "publisher", extractName: (m) => m[1] },
  { pattern: RABBITMQ_CONSUME, role: "consumer", extractName: (m) => m[1] },

  // Kafka
  { pattern: KAFKA_PRODUCER_SEND, role: "publisher", extractName: (m) => m[1] },
  { pattern: KAFKA_CONSUMER_SUBSCRIBE, role: "consumer", extractName: (m) => m[1] },

  // Redis pub/sub & NATS (same .publish/.subscribe API pattern)
  { pattern: REDIS_PUBLISH, role: "publisher", extractName: (m) => m[1] },
  { pattern: REDIS_SUBSCRIBE, role: "consumer", extractName: (m) => m[1] },

  // AWS SQS
  { pattern: SQS_SEND, role: "publisher", extractName: (m) => extractSqsQueueName(m[1]) },
  { pattern: SQS_RECEIVE, role: "consumer", extractName: (m) => extractSqsQueueName(m[1]) },

  // AWS SNS
  { pattern: SNS_PUBLISH, role: "publisher", extractName: (m) => extractSnsTopicName(m[1]) },

  // BullMQ / Bull
  { pattern: BULL_QUEUE, role: "publisher", extractName: (m) => m[1] },
  { pattern: BULL_WORKER, role: "consumer", extractName: (m) => m[1] },

  // Celery
  { pattern: CELERY_TASK_DECORATOR, role: "consumer", extractName: (m) => normalizeName(m[1]) },
  { pattern: SEND_TASK, role: "publisher", extractName: (m) => normalizeName(m[1]) },
];

/**
 * Detect message queue publishers and consumers in source files.
 *
 * @param scannedFiles - Array of absolute file paths from the file scanner
 * @returns Array of discovered services with type 'message-queue'
 */
export function detectMessageQueueServices(scannedFiles: string[]): MessageQueueService[] {
  const results: MessageQueueService[] = [];
  const seen = new Set<string>();

  for (const filePath of scannedFiles) {
    const ext = path.extname(filePath).toLowerCase();
    if (!SOURCE_EXTS.has(ext)) continue;

    let content: string;
    try {
      content = fs.readFileSync(filePath, "utf-8");
    } catch {
      continue;
    }

    for (const { pattern, role, extractName } of PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(content)) !== null) {
        const name = extractName(match);
        if (!name) continue;

        const key = `${name}:${role}:${filePath}`;
        if (seen.has(key)) continue;
        seen.add(key);

        results.push({
          name,
          type: "message-queue",
          role,
          source: filePath,
        });
      }
    }
  }

  return results;
}
