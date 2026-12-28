import { describe, expect, it } from "vitest";

import * as farazsms from "../src/farazsms.js";
import * as root from "../src/index.js";
import * as kavenegar from "../src/kavenegar.js";
import * as smsIr from "../src/sms-ir.js";

describe("public entrypoints", () => {
	it("retain the root provider and compatibility exports", () => {
		expect(root.KavenegarSmsProvider).toBe(kavenegar.KavenegarSmsProvider);
		expect(root.SmsIrProvider).toBe(smsIr.SmsIrProvider);
		expect(root.FarazSmsProvider).toBe(farazsms.FarazSmsProvider);
		expect(root.SmsIrSmsProvider).toBe(root.SmsIrProvider);
		expect(root.KavenegarError).toBe(kavenegar.KavenegarError);
		expect(root.SmsIrError).toBe(smsIr.SmsIrError);
		expect(root.FarazSmsError).toBe(farazsms.FarazSmsError);
		expect(root.SmsProviderPool).toBeTypeOf("function");
		expect(root.InMemoryCircuitBreaker).toBeTypeOf("function");
		expect(root.PriorityRoutingStrategy).toBeTypeOf("function");
		expect(root.WeightedRoundRobinStrategy).toBeTypeOf("function");
	});

	it("retain parser exports on provider entrypoints", () => {
		expect(kavenegar.parseKavenegarResponse).toBeTypeOf("function");
		expect(kavenegar.parseKavenegarSendEntries).toBeTypeOf("function");
		expect(smsIr.parseSmsIrPayload).toBeTypeOf("function");
		expect(smsIr.parseSmsIrPackMessages).toBeTypeOf("function");
		expect(farazsms.parseFarazSmsPayload).toBeTypeOf("function");
		expect(farazsms.parseFarazSmsSendResult).toBeTypeOf("function");
	});
});
