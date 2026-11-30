import "dotenv/config";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { client, db } from "@/server/db";
import { users } from "@/server/db/schema";
import { hashPassword, passwordMaxLength } from "@/server/password";

const ownerInput = z.object({
  email: z.string().trim().email().toLowerCase(),
  name: z.string().trim().min(1),
  password: z.string().min(1).max(passwordMaxLength),
});

async function readOwner(): Promise<unknown> {
  if (!process.stdin.isTTY) return JSON.parse(readFileSync(0, "utf8"));

  let hideOutput = false;
  const output = new Writable({
    write(chunk, encoding, done) {
      if (!hideOutput) process.stderr.write(chunk, encoding);
      done();
    },
  });
  const prompt = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  try {
    const email = await prompt.question("Owner email: ");
    const name = await prompt.question("Owner name: ");
    process.stderr.write("Owner password: ");
    hideOutput = true;
    const password = await prompt.question("");
    process.stderr.write("\n");
    return { email, name, password };
  } finally {
    prompt.close();
  }
}

try {
  const input = ownerInput.safeParse(await readOwner());
  if (!input.success) {
    console.error("Enter a valid email, name, and password.");
    process.exitCode = 1;
  } else {
    const { email, name, password } = input.data;
    const passwordHash = await hashPassword(password);
    const passwordChangedAt = new Date();
    const updated = await db.transaction(async (tx) => {
      const [owner] = await tx.select({ id: users.id }).from(users).where(eq(users.role, "owner")).limit(1);
      if (owner) {
        await tx.update(users).set({ email, name, passwordHash, passwordChangedAt, sessionVersion: sql`${users.sessionVersion} + 1` })
          .where(eq(users.id, owner.id));
        return true;
      }
      await tx.insert(users).values({ email, name, passwordHash, passwordChangedAt });
      return false;
    });
    console.log(updated ? "Owner updated. Existing sessions are invalid." : "Owner created.");
  }
} catch {
  console.error("Could not provision the owner. Check the input and database migration.");
  process.exitCode = 1;
} finally {
  client.close();
}
