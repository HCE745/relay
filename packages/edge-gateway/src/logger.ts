import winston from "winston"

export function createLogger(label: string) {
  return winston.createLogger({
    level: process.env.LOG_LEVEL || "info",
    format: winston.format.combine(
      winston.format.label({ label }),
      winston.format.timestamp(),
      winston.format.printf(({ level, message, label: lbl, timestamp }) =>
        `${timestamp} [${lbl}] ${level.toUpperCase()}: ${message}`
      )
    ),
    transports: [new winston.transports.Console()],
  })
}
