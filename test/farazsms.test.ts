import { describe, expect, it } from "vitest";

import type { SmsHttpFetcher } from "../src/contracts/http";
import { FarazSmsError } from "../src/errors/farazsms-error";
import { SmsProviderPool } from "../src/pool/sms-provider-pool";
import { FarazSmsProvider } from "../src/providers/farazsms/farazsms-provider";

function response(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

function sendSuccess(id = 6976329, type = "simple") {
	return {
		status: "success",
		message: "",
		data: {
			id,
			type,
			status: "in-queue",
			metadata: {},
			schedule: null,
		},
	};
}

describe("FarazSmsProvider", () => {
	it("sends simple and pattern messages using documented JSON payloads", async () => {
		const requests: Array<{ url: string; body: string; headers: Headers }> = [];
		const fetcher: SmsHttpFetcher = async (input, init) => {
			requests.push({
				url: String(input),
				body: String(init?.body ?? ""),
				headers: new Headers(init?.headers),
			});
			return requests.at(-1)?.url.includes("pattern")
				? response(sendSuccess(99, "pattern"))
				: response(sendSuccess(42));
		};
		const provider = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			fetcher,
		});

		const simple = await provider.sendMessage({
			recipient: "09121234567",
			message: "hello",
		});
		const pattern = await provider.sendTemplate({
			recipient: "09121234567",
			code: "otp-pattern",
			attributes: { code: "123456" },
		});

		expect(simple.messageId).toBe("42");
		expect(pattern.messageId).toBe("99");
		expect(requests[0]?.url).toBe("https://api.farazsms.com/ws/v1/sms/simple");
		expect(requests[0]?.headers.get("api-key")).toBe("secret-key");
		expect(requests[0]?.headers.get("content-type")).toBe("application/json");
		expect(requests[0]?.headers.get("accept")).toBe("application/json");
		expect(JSON.parse(requests[0]?.body ?? "{}")).toEqual({
			text: "hello",
			recipients: ["09121234567"],
			line_number: "90008361",
			number_format: "english",
		});
		expect(requests[1]?.url).toBe("https://api.farazsms.com/ws/v1/sms/pattern");
		expect(JSON.parse(requests[1]?.body ?? "{}")).toEqual({
			code: "otp-pattern",
			attributes: { code: "123456" },
			recipient: "09121234567",
			line_number: "90008361",
			number_format: "english",
		});
	});

	it("sends bulk and peer-to-peer messages and converts +98 recipients", async () => {
		const requests: Array<{ url: string; body: string }> = [];
		const fetcher: SmsHttpFetcher = async (input, init) => {
			requests.push({ url: String(input), body: String(init?.body ?? "") });
			if (String(input).includes("peer-to-peer")) {
				return response({
					status: "success",
					message: "",
					data: [
						{ id: 11, type: "peer-to-peer", status: "in-queue", schedule: null },
						{ id: 12, type: "peer-to-peer", status: "in-queue", schedule: null },
					],
				});
			}
			return response(sendSuccess(7));
		};
		const provider = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			fetcher,
		});

		const bulk = await provider.sendBulk({
			recipients: ["+989121234567", "09120000002"],
			message: "bulk",
		});
		const peers = await provider.sendLikeToLike({
			recipients: ["09120000000", "09120000002"],
			messages: ["hello one", "hello two"],
		});

		expect(bulk.batchId).toBe("7");
		expect(bulk.messages.map((item) => item.recipient)).toEqual([
			"09121234567",
			"09120000002",
		]);
		expect(JSON.parse(requests[0]?.body ?? "{}")).toEqual({
			text: "bulk",
			recipients: ["09121234567", "09120000002"],
			line_number: "90008361",
			number_format: "english",
		});
		expect(peers.messages.map((item) => item.messageId)).toEqual(["11", "12"]);
		expect(JSON.parse(requests[1]?.body ?? "{}")).toEqual({
			peers: [
				{ text: "hello one", recipients: ["09120000000"] },
				{ text: "hello two", recipients: ["09120000002"] },
			],
			line_number: "90008361",
			number_format: "english",
		});
	});

	it("supports send-request reports, delivery status, and inbox reads", async () => {
		const requests: Array<{ url: string; method: string }> = [];
		const fetcher: SmsHttpFetcher = async (input, init) => {
			const url = String(input);
			requests.push({ url, method: init?.method ?? "GET" });
			if (url.includes("/items")) {
				return response({
					status: "success",
					message: "",
					data: {
						current_page: 1,
						per_page: 20,
						data: [
							{
								id: 11,
								request_id: 6976329,
								destination: "09120000000",
								text: "hello",
								status: "delivered",
								status_text: "delivered",
							},
						],
					},
				});
			}
			if (url.includes("/send_request/")) {
				return response({
					status: "success",
					message: "",
					data: {
						sendRequest: {
							id: 6976329,
							type: "simple",
							status: "sent",
							schedule: null,
							sent_text: "hello",
							line: { id: 12, number: "90008361" },
						},
					},
				});
			}
			if (url.includes("/inbox")) {
				return response({
					status: "success",
					message: "",
					data: {
						current_page: 1,
						per_page: 10,
						data: [
							{
								from: "09120000000",
								to: "90008361",
								text: "reply",
								recievedAt: "2026-10-05T10:28:50.000000Z",
							},
						],
					},
				});
			}
			return response({
				status: "success",
				message: "",
				data: {
					current_page: 1,
					per_page: 20,
					data: [{ id: 6976329, type: "simple", status: "sent" }],
				},
			});
		};
		const provider = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			fetcher,
		});

		expect((await provider.listSendRequests())[0]?.id).toBe("6976329");
		expect((await provider.getSendRequest(6976329)).status).toBe("sent");
		expect((await provider.getSendRequestItems(6976329))[0]?.recipient).toBe(
			"09120000000",
		);
		expect(
			(await provider.getDeliveryStatus({ messageIds: [6976329] }))[0]?.providerStatus,
		).toBe("delivered");
		expect((await provider.getReceivedMessages()).items[0]?.message).toBe("reply");
		expect(requests.every((item) => item.method === "GET")).toBe(true);
	});

	it("rejects Kavenegar-only raw fields", async () => {
		const fetcher: SmsHttpFetcher = async () => response({});
		const provider = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			fetcher,
		});

		await expect(
			provider.sendMessage({
				recipient: "0912",
				message: "test",
				sender: "1000",
			} as never),
		).rejects.toThrow('Unrecognized key: "sender"');
		await expect(
			provider.sendBulk({
				recipients: ["0912"],
				message: "test",
				sender: "1000",
			} as never),
		).rejects.toThrow('Unrecognized key: "sender"');
	});

	it("rejects provider failures and invalid credentials", async () => {
		const fetcher: SmsHttpFetcher = async () =>
			response({ status: "error", message: "Api-Key not valid", data: null }, 401);
		const provider = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			fetcher,
		});

		await expect(
			provider.sendMessage({ recipient: "0912", message: "test" }),
		).rejects.toThrow("Api-Key not valid");
		await expect(
			provider.sendTemplate({
				recipient: "0912",
				code: "",
				attributes: { code: "123456" },
			}),
		).rejects.toThrow("Invalid input");
	});

	it("does not replay send requests through the legacy HTTP retry option", async () => {
		let calls = 0;
		const provider = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			retry: { maxAttempts: 3, initialDelayMs: 0, sleep: async () => undefined },
			fetcher: async () => {
				calls += 1;
				return new Response("unavailable", { status: 503 });
			},
		});

		await expect(
			provider.sendMessage({ recipient: "0912", message: "hello" }),
		).rejects.toBeInstanceOf(Error);
		expect(calls).toBe(1);
	});

	it("rejects malformed successful payloads without exposing secrets", async () => {
		const fetcher: SmsHttpFetcher = async () =>
			response({ status: "success", data: { type: "simple" } });
		const provider = new FarazSmsProvider({
			apiKey: "super-secret-api-key",
			lineNumber: "90008361",
			fetcher,
		});

		let error: unknown;
		try {
			await provider.sendBulk({ recipients: ["0912"], message: "private message" });
		} catch (value) {
			error = value;
		}
		expect(error).toBeInstanceOf(Error);
		const message = (error as Error).message;
		expect(message).toContain("send data");
		expect(message).not.toContain("super-secret-api-key");
		expect(message).not.toContain("private message");
	});

	it("schedules simple messages with a Tehran timestamp", async () => {
		let body = "";
		const fetcher: SmsHttpFetcher = async (_input, init) => {
			body = String(init?.body ?? "");
			return response({
				status: "success",
				message: "",
				data: {
					id: 5,
					type: "simple",
					status: "in-queue",
					schedule: "2026-03-20 13:30:00",
				},
			});
		};
		const provider = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			fetcher,
		});

		const result = await provider.sendMessage({
			recipient: "09121234567",
			message: "later",
			sendAt: Date.UTC(2026, 2, 20, 10, 0, 0) / 1_000,
		});

		expect(result.status).toBe("scheduled");
		expect(JSON.parse(body).schedule).toBe("2026-03-20 13:30:00");
	});

	it("falls back cleanly when Faraz SMS returns an empty error message", async () => {
		const provider = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			fetcher: async () => response({ status: "error", message: "", data: null }, 401),
		});

		await expect(
			provider.sendMessage({ recipient: "09121234567", message: "hello" }),
		).rejects.toMatchObject({
			name: "FarazSmsError",
			message: "Faraz SMS rejected the request",
			httpStatus: 401,
			providerStatus: "error",
			deliveryOutcome: "rejected",
			retryable: false,
		});
	});

	it("rejects terminal send failure statuses and preserves retry metadata", async () => {
		const insufficient = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			fetcher: async () =>
				response({
					status: "success",
					message: "",
					data: { id: 1, type: "simple", status: "insufficient-balance" },
				}),
		});
		const rejected = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			fetcher: async () =>
				response({
					status: "success",
					message: "",
					data: { id: 2, type: "simple", status: "rejected" },
				}),
		});

		await expect(
			insufficient.sendMessage({ recipient: "09121234567", message: "hello" }),
		).rejects.toMatchObject({
			name: "FarazSmsError",
			httpStatus: 200,
			providerStatus: "insufficient-balance",
			deliveryOutcome: "rejected",
			retryable: true,
		});
		await expect(
			rejected.sendTemplate({
				recipient: "09121234567",
				code: "otp-pattern",
				attributes: { code: "123456" },
			}),
		).rejects.toMatchObject({
			name: "FarazSmsError",
			httpStatus: 200,
			providerStatus: "rejected",
			deliveryOutcome: "rejected",
			retryable: false,
		});
	});

	it("marks mixed peer-to-peer failures as unknown outcome and pure failures as rejected", async () => {
		const mixed = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			fetcher: async () =>
				response({
					status: "success",
					message: "",
					data: [
						"invalid peer",
						{ id: 12, type: "peer-to-peer", status: "in-queue", schedule: null },
					],
				}),
		});
		const allRejected = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			fetcher: async () =>
				response({
					status: "success",
					message: "",
					data: ["invalid one", "invalid two"],
				}),
		});

		await expect(
			mixed.sendLikeToLike({
				recipients: ["09120000000", "09120000002"],
				messages: ["one", "two"],
			}),
		).rejects.toMatchObject({
			name: "FarazSmsError",
			httpStatus: 200,
			deliveryOutcome: "unknown",
			retryable: false,
		});
		await expect(
			allRejected.sendLikeToLike({
				recipients: ["09120000000", "09120000002"],
				messages: ["one", "two"],
			}),
		).rejects.toMatchObject({
			name: "FarazSmsError",
			httpStatus: 200,
			deliveryOutcome: "rejected",
			retryable: false,
		});
	});

	it("fails over in SmsProviderPool on insufficient balance", async () => {
		const faraz = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			fetcher: async () =>
				response({
					status: "success",
					message: "",
					data: { id: 10, type: "simple", status: "insufficient-balance" },
				}),
		});
		const pool = new SmsProviderPool({
			providers: [
				{
					name: "farazsms",
					priority: 1,
					sendMessage: (message) =>
						faraz.sendMessage({
							recipient: message.recipient,
							message: message.message,
						}),
				},
				{
					name: "backup",
					priority: 2,
					sendMessage: async () => ({
						provider: "backup",
						messageId: "backup-1",
						status: "accepted",
					}),
				},
			],
		});

		const result = await pool.sendMessage({
			recipient: "09121234567",
			message: "hello",
		});
		expect(result.provider).toBe("backup");
		expect(result.messageId).toBe("backup-1");
	});

	it("rejects whitespace-only response identifiers", async () => {
		const provider = new FarazSmsProvider({
			apiKey: "secret-key",
			lineNumber: "90008361",
			fetcher: async () =>
				response({
					status: "success",
					message: "",
					data: { id: "   ", type: "simple", status: "in-queue" },
				}),
		});

		let error: unknown;
		try {
			await provider.sendMessage({ recipient: "09121234567", message: "hello" });
		} catch (value) {
			error = value;
		}
		expect(error).toBeInstanceOf(FarazSmsError);
		expect((error as FarazSmsError).httpStatus).toBe(200);
	});
});
