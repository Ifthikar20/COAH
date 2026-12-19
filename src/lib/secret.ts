import "server-only";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getConfig, MIN_SECRET_LENGTH, type AppConfig } from "@/lib/config";
import { devDataDir } from "@/lib/data-dir";
import { NotConfiguredError } from "@/lib/errors";

/**
 * The secret that signs emailed links and keys the IP hashes.
 *
 * Production must set APP_SECRET. Development generates one on first use and
 * keeps it in `.data/dev-secret`, so links from earlier runs keep working.
 */
export function getAppSecret(
  config: Pick<AppConfig, "appSecret" | "isProduction"> = getConfig(),
  dataDir: string = devDataDir(),
): string {
  if (config.appSecret) return config.appSecret;
  if (config.isProduction) {
    throw new NotConfiguredError(
      `APP_SECRET is not set, or is shorter than ${MIN_SECRET_LENGTH} characters.`,
    );
  }
  return developmentSecret(path.join(dataDir, "dev-secret"));
}

function developmentSecret(file: string): string {
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try {
      // "wx" never overwrites. If another process created the file since the
      // check above, its secret wins and is the one read below.
      fs.writeFileSync(file, randomBytes(48).toString("hex"), { mode: 0o600, flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }

  const secret = fs.readFileSync(file, "utf8").trim();
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `${file} is empty or too short. Delete it and a new development secret is generated on the next request.`,
    );
  }
  return secret;
}
