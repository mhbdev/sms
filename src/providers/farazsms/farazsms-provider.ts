import type { z } from "zod";
import type {
	FarazSmsBulkMessage,
	FarazSmsBulkSendResult,
	FarazSmsInboxPage,
	FarazSmsInboxQuery,
	FarazSmsLikeToLikeMessage,
	FarazSmsMessage,
	FarazSmsNumberFormat,
	FarazSmsProviderOptions,
	FarazSmsSendRequest,
	FarazSmsSendRequestItem,
	FarazSmsSendRequestItemQuery,
	FarazSmsSendRequestQuery,
	FarazSmsSendResult,
	FarazSmsStatusQuery,
	FarazSmsTemplateMessage,
} from "../../contracts/farazsms.js";
import type {
	SmsBulkSender,
	SmsDeliveryStatus,
	SmsDeliveryStatusReader,
	SmsInboxReader,
	SmsMessageSender,
	SmsTemplateSender,
} from "../../contracts/sms.js";
import { FarazSmsError } from "../../errors/farazsms-error.js";
import { SmsProviderError } from "../../errors/sms-error.js";
import {
	SmsHttpTransport,
	toUnixSeconds,
	validateRecipients,
	validateRequiredString,
} from "../../transport/http.js";
import {
	deliveryStatusQuerySchema,
	farazSmsBulkMessageSchema,
	farazSmsInboxQuerySchema,
	farazSmsLikeToLikeSchema,
	farazSmsMessageSchema,
	farazSmsOptionsSchema,
	farazSmsSendRequestItemQuerySchema,
	farazSmsSendRequestQuerySchema,
	farazSmsTemplateSchema,
	localIdSchema,
	parseInput,
	signalOptionsSchema,
} from "../../validation/schemas.js";
import {
	parseFarazSmsInbox,
	parseFarazSmsLikeToLikeResult,
	parseFarazSmsSendRequest,
	parseFarazSmsSendRequestItems,
	parseFarazSmsSendRequests,
	parseFarazSmsSendResult,
} from "./farazsms-api.js";

const DEFAULT_BASE_URL = "https://api.farazsms.com";
const DEFAULT_NUMBER_FORMAT: FarazSmsNumberFormat = "english";

export class FarazSmsProvider
	implements
		SmsMessageSender<FarazSmsMessage, FarazSmsSendResult>,
		SmsTemplateSender<FarazSmsTemplateMessage, FarazSmsSendResult>,
		SmsBulkSender<FarazSmsBulkMessage, FarazSmsBulkSendResult>,
		SmsDeliveryStatusReader<FarazSmsStatusQuery, readonly SmsDeliveryStatus[]>,
		SmsInboxReader<FarazSmsInboxQuery>
{
	readonly name = "farazsms";
	private readonly apiKey: string;
	private readonly lineNumber: string;
	private readonly numberFormat: FarazSmsNumberFormat;
	private readonly baseUrl: string;
	private readonly transport: SmsHttpTransport;

	constructor(options: FarazSmsProviderOptions) {
		const validated = parseFarazSmsInput(farazSmsOptionsSchema, options);
		this.apiKey = validated.apiKey;
		this.lineNumber = String(validated.lineNumber);
		validateRequiredString(this.lineNumber, "Faraz SMS line number");
		this.numberFormat = validated.numberFormat ?? DEFAULT_NUMBER_FORMAT;
		this.baseUrl = (validated.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
		this.transport = new SmsHttpTransport({
			fetcher: validated.fetcher ?? fetch,
			timeoutMs: validated.timeoutMs ?? 10_000,
			retry: validated.retry,
			defaultHeaders: {
				"Api-Key": this.apiKey,
				Accept: "application/json",
				"Content-Type": "application/json",
				...validated.defaultHeaders,
			},
		});
	}

	static toLocalRecipient(phoneNumber: string): string {
		return phoneNumber.startsWith("+98") ? `0${phoneNumber.slice(3)}` : phoneNumber;
	}

	async sendMessage(input: FarazSmsMessage): Promise<FarazSmsSendResult> {
		input = parseFarazSmsInput(farazSmsMessageSchema, input);
		const result = await this.sendBulk({
			recipients: [input.recipient],
			message: input.message,
			sendAt: input.sendAt,
			signal: input.signal,
		});
		const first = result.messages[0];
		if (!first) throw new FarazSmsError("Faraz SMS returned no message result");
		return {
			...first,
			provider: "farazsms",
			batchId: result.batchId,
			messageIds: result.messages.map((item) => item.messageId),
		};
	}

	async sendBulk(input: FarazSmsBulkMessage): Promise<FarazSmsBulkSendResult> {
		input = parseFarazSmsInput(farazSmsBulkMessageSchema, input);
		validateRecipients(input.recipients);
		const body: Record<string, unknown> = {
			text: validateRequiredString(input.message, "Message"),
			recipients: input.recipients.map(FarazSmsProvider.toLocalRecipient),
			line_number: this.lineNumber,
			number_format: this.numberFormat,
		};
		const schedule = toFarazSchedule(input.sendAt);
		if (schedule !== undefined) body.schedule = schedule;
		const response = await this.request(
			"ws/v1/sms/simple",
			body,
			"POST",
			input.signal,
			false,
		);
		const result = parseFarazSmsSendResult(response, await response.text());
		return this.toBulkSendResult(input.recipients, input.sendAt, result);
	}

	async sendLikeToLike(
		input: FarazSmsLikeToLikeMessage,
	): Promise<FarazSmsBulkSendResult> {
		input = parseFarazSmsInput(farazSmsLikeToLikeSchema, input);
		validateRecipients(input.recipients);
		if (input.recipients.length !== input.messages.length) {
			throw new FarazSmsError(
				"Faraz SMS recipients and messages must have equal lengths",
			);
		}
		const body: Record<string, unknown> = {
			peers: input.recipients.map((recipient, index) => ({
				text: validateRequiredString(input.messages[index] ?? "", "Message"),
				recipients: [FarazSmsProvider.toLocalRecipient(recipient)],
			})),
			line_number: this.lineNumber,
			number_format: this.numberFormat,
		};
		const schedule = toFarazSchedule(input.sendAt);
		if (schedule !== undefined) body.schedule = schedule;
		const response = await this.request(
			"ws/v1/sms/peer-to-peer",
			body,
			"POST",
			input.signal,
			false,
		);
		const results = parseFarazSmsLikeToLikeResult(response, await response.text());
		if (results.length !== input.recipients.length) {
			throw new FarazSmsError(
				"Faraz SMS response returned a peer count that does not match the recipients",
				{ httpStatus: response.status, deliveryOutcome: "unknown" },
			);
		}
		const messages = results.map((result, index) => ({
			...result,
			recipient: FarazSmsProvider.toLocalRecipient(input.recipients[index] ?? ""),
			status: input.sendAt === undefined ? result.status : ("scheduled" as const),
		}));
		return {
			provider: "farazsms",
			batchId: messages[0]?.batchId,
			messages,
		};
	}

	async sendTemplate(input: FarazSmsTemplateMessage): Promise<FarazSmsSendResult> {
		input = parseFarazSmsInput(farazSmsTemplateSchema, input);
		const response = await this.request(
			"ws/v1/sms/pattern",
			{
				code: validateRequiredString(input.code, "Faraz SMS pattern code"),
				attributes: input.attributes,
				recipient: FarazSmsProvider.toLocalRecipient(
					validateRequiredString(input.recipient, "Recipient"),
				),
				line_number: this.lineNumber,
				number_format: this.numberFormat,
			},
			"POST",
			input.signal,
			false,
		);
		const result = parseFarazSmsSendResult(response, await response.text());
		return {
			...result,
			recipient: FarazSmsProvider.toLocalRecipient(input.recipient),
		};
	}

	async getDeliveryStatus(
		query: FarazSmsStatusQuery,
	): Promise<readonly SmsDeliveryStatus[]> {
		query = parseFarazSmsInput(deliveryStatusQuerySchema, query);
		if (query.messageIds.length === 0)
			throw new FarazSmsError("messageIds must contain at least one identifier");
		const pages = await Promise.all(
			query.messageIds.map((messageId) =>
				this.getSendRequestItems(messageId, { signal: query.signal }),
			),
		);
		return pages.flat().map((item) => ({
			messageId: item.id,
			providerStatus: item.status,
			...(item.statusText === undefined ? {} : { statusText: item.statusText }),
			recipient: item.recipient,
		}));
	}

	async listSendRequests(
		input: FarazSmsSendRequestQuery = {},
	): Promise<readonly FarazSmsSendRequest[]> {
		input = parseFarazSmsInput(farazSmsSendRequestQuerySchema, input);
		const query = new URLSearchParams();
		if (input.page !== undefined) query.set("page", String(input.page));
		if (input.limit !== undefined) query.set("limit", String(input.limit));
		if (input.search) query.set("search", input.search);
		if (input.status) query.set("status", input.status);
		if (input.type) query.set("type", input.type);
		if (input.lineId !== undefined) query.set("line_id", String(input.lineId));
		const response = await this.request(
			`ws/v1/send_request${query.size ? `?${query}` : ""}`,
			undefined,
			"GET",
			input.signal,
		);
		return parseFarazSmsSendRequests(response, await response.text());
	}

	async getSendRequest(
		requestId: string | number,
		options: Readonly<{ signal?: AbortSignal }> = {},
	): Promise<FarazSmsSendRequest> {
		requestId = parseFarazSmsInput(localIdSchema, requestId);
		options = parseFarazSmsInput(signalOptionsSchema, options);
		const id = validateRequiredString(String(requestId), "Send request ID");
		const response = await this.request(
			`ws/v1/send_request/${encodeURIComponent(id)}`,
			undefined,
			"GET",
			options.signal,
		);
		return parseFarazSmsSendRequest(response, await response.text());
	}

	async getSendRequestItems(
		requestId: string | number,
		input: FarazSmsSendRequestItemQuery = {},
	): Promise<readonly FarazSmsSendRequestItem[]> {
		requestId = parseFarazSmsInput(localIdSchema, requestId);
		input = parseFarazSmsInput(farazSmsSendRequestItemQuerySchema, input);
		const id = validateRequiredString(String(requestId), "Send request ID");
		const query = new URLSearchParams();
		if (input.page !== undefined) query.set("page", String(input.page));
		if (input.limit !== undefined) query.set("limit", String(input.limit));
		if (input.search) query.set("search", input.search);
		if (input.status) query.set("status", input.status);
		const response = await this.request(
			`ws/v1/send_request/${encodeURIComponent(id)}/items${query.size ? `?${query}` : ""}`,
			undefined,
			"GET",
			input.signal,
		);
		return parseFarazSmsSendRequestItems(response, await response.text());
	}

	async getReceivedMessages(query: FarazSmsInboxQuery = {}): Promise<FarazSmsInboxPage> {
		query = parseFarazSmsInput(farazSmsInboxQuerySchema, query);
		const params = new URLSearchParams();
		if (query.page !== undefined) params.set("page", String(query.page));
		if (query.limit !== undefined) params.set("limit", String(query.limit));
		const response = await this.request(
			`ws/v1/inbox${params.size ? `?${params}` : ""}`,
			undefined,
			"GET",
			query.signal,
		);
		return parseFarazSmsInbox(response, await response.text());
	}

	private async request(
		path: string,
		body?: unknown,
		method = "POST",
		signal?: AbortSignal,
		retry = true,
	): Promise<Response> {
		try {
			return await this.transport.request(
				`${this.baseUrl}/${path}`,
				{
					method,
					...(body === undefined ? {} : { body: JSON.stringify(body) }),
				},
				{ signal, retry },
			);
		} catch (error) {
			if (error instanceof FarazSmsError) throw error;
			if (error instanceof SmsProviderError) {
				throw new FarazSmsError("Faraz SMS request failed to send", {
					cause: error,
					httpStatus: error.httpStatus,
					providerStatus: error.providerStatus,
					retryable: error.retryable,
					retryAfterMs: error.retryAfterMs,
					deliveryOutcome: error.deliveryOutcome,
				});
			}
			throw new FarazSmsError("Faraz SMS request failed to send", { cause: error });
		}
	}

	private toBulkSendResult(
		recipients: readonly string[],
		sendAt: number | Date | undefined,
		result: FarazSmsSendResult,
	): FarazSmsBulkSendResult {
		return {
			provider: "farazsms",
			batchId: result.batchId ?? result.messageId ?? undefined,
			messages: recipients.map((recipient) => ({
				provider: "farazsms",
				messageId: result.messageId,
				status: sendAt === undefined ? result.status : "scheduled",
				recipient: FarazSmsProvider.toLocalRecipient(recipient),
				batchId: result.batchId ?? result.messageId ?? undefined,
				...(result.providerStatus === undefined
					? {}
					: { providerStatus: result.providerStatus }),
				...(result.providerMessage === undefined
					? {}
					: { providerMessage: result.providerMessage }),
			})),
		};
	}
}

function parseFarazSmsInput<TSchema extends z.ZodType>(
	schema: TSchema,
	value: unknown,
): z.output<TSchema> {
	return parseInput(
		schema,
		value,
		(message, cause) => new FarazSmsError(message, { cause }),
	);
}

function toFarazSchedule(value: number | Date | undefined): string | undefined {
	const seconds = toUnixSeconds(value);
	if (seconds === undefined) return undefined;
	const parts = new Intl.DateTimeFormat("en-GB", {
		timeZone: "Asia/Tehran",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hourCycle: "h23",
	}).formatToParts(new Date(seconds * 1_000));
	const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
	return `${lookup.year}-${lookup.month}-${lookup.day} ${lookup.hour}:${lookup.minute}:${lookup.second}`;
}
