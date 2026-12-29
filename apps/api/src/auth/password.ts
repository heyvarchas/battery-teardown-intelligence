import argon2 from 'argon2';

const ARGON2ID_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MiB (OWASP baseline)
  timeCost: 3,
  parallelism: 1,
};

let dummyHashPromise: Promise<string> | null = null;

function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = argon2.hash('dummy-timing-equalization-password', ARGON2ID_OPTIONS);
  }
  return dummyHashPromise;
}

export async function hashPassword(plainPassword: string): Promise<string> {
  return argon2.hash(plainPassword, ARGON2ID_OPTIONS);
}

export async function verifyPassword(
  passwordHash: string,
  plainPassword: string,
): Promise<boolean> {
  try {
    return await argon2.verify(passwordHash, plainPassword);
  } catch {
    return false;
  }
}

/**
 * Runs an Argon2id verification against a dummy hash when an email does not exist,
 * reducing timing differences between unknown emails and incorrect passwords.
 */
export async function verifyDummyPassword(plainPassword: string): Promise<void> {
  const dummy = await getDummyHash();
  try {
    await argon2.verify(dummy, plainPassword);
  } catch {
    // Ignore errors on dummy verification
  }
}
