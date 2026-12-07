import assert from "node:assert/strict";
import { parseSignup } from "../lib/server/auth-service";

const valid = {
  verificationMethod: "password",
  username: "New.User",
  password: "private-example-password-9472",
  confirmPassword: "private-example-password-9472",
};

const parsed = parseSignup(valid);
assert.equal(parsed.verificationMethod, "password");
assert.equal(parsed.username, "new.user");
assert.throws(() => parseSignup({ ...valid, confirmPassword: "a different password" }),
  { status: 400, message: "비밀번호가 서로 다릅니다." });
assert.throws(() => parseSignup({ ...valid, username: "root0226" }), { status: 400 });
assert.throws(() => parseSignup({ ...valid, username: "2invalid" }), { status: 400 });
assert.equal(parseSignup({ verificationMethod: "email", email: "PERSON@example.com" }).verificationMethod, "email");
console.log("Password signup validation passed");
