import { z } from "zod";
import type {
	FarazSmsInboxPage,
	FarazSmsReceivedMessage,
	FarazSmsSendRequest,
	FarazSmsSendRequestItem,
	FarazSmsSendResult,
} from "../../contracts/farazsms.js";
import { FarazSmsError } from "../../errors/farazsms-error.js";
import { parseRetryAfterMs } from "../../transport/http.js";

type FarazSmsPayload = Readonly<{
	status: string;
	message?: string;
	data?: unknown;
}>;

const stringLikeSchema = z.union([z.string(), z.number().finite()]);
const payloadSchema = z
	.object({
		status: z.string(),
		message: z.unknown().optional(),
		data: z.unknown().optional(),
	})
	.loose();
const sendDataSchema = z
	.object({
		id: stringLikeSchema,
		type: z.string().optional(),
		status: z.string().optional(),
		schedule: z.union([z.string(), z.null()]).optional(),
	})
	.loose();
const sendRequestSchema = z
	.object({
		id: stringLikeSchema,
		type: z.string(),
		status: z.string(),
		schedule: z.union([z.string(), z.null()]).optional(),
		sent_text: z.union([z.string(), z.null()]).optional(),
		line: z
			.object({
				number: stringLikeSchema.optional(),
			})
			.loose()
			.optional(),
	})
	.loose();
const sendRequestDetailSchema = z
	.object({
		sendRequest: sendRequestSchema,
	})
	.loose();
const sendRequestItemSchema = z
	.object({
		id: stringLikeSchema,
		request_id: stringLikeSchema,
		destination: stringLikeSchema,
		text: z.union([z.string(), z.null()]).optional(),
		status: z.string(),
		status_text: z.union([z.string(), z.null()]).optional(),
	})
	.loose();
const pagedSchema = z
	.object({
		current_page: z.number().finite().optional(),
		per_page: z.number().finite().optional(),
		data: z.array(z.unknown()),
	})
	.loose();
const inboxMessageSchema = z
	.object({
		from: stringLikeSchema,
		to: stringLikeSchema,
		text: z.string(),
		recievedAt: z.string().optional(),
		receivedAt: z.string().optional(),
		id: stringLikeSchema.optional(),
	})
	.loose();
const likeToLikeEntrySchema = z.union([sendDataSchema, z.string(), z.number().finite()]);

export function parseFarazSmsPayload(
	response: Response,
	rawResponse: string,
): FarazSmsPayload {
	let value: unknown;
	try {
		value = JSON.parse(rawResponse);
	} catch (error) {
		throw new FarazSmsError("Faraz SMS returned a non-JSON response", {
			httpStatus: response.status,
			cause: error,
			retryable: response.status === 429 || response.status >= 500,
			deliveryOutcome:
				response.status === 429 ||
				(response.status >= 400 && response.status < 500 && response.status !== 408)
					? "rejected"
					: "unknown",
			retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
		});
	}
	const parsed = payloadSchema.safeParse(value);
	if (!parsed.success) {
		throw new FarazSmsError("Faraz SMS returned an invalid response payload", {
			httpStatus: response.status,
			cause: parsed.error,
			retryable: response.status === 429 || response.status >= 500,
			deliveryOutcome:
				response.status === 429 ||
				(response.status >= 400 && response.status < 500 && response.status !== 408)
					? "rejected"
					: "unknown",
			retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
		});
	}
	const message = messageValue(parsed.data.message);
	if (!response.ok || parsed.data.status !== "success") {
		throw new FarazSmsError(message ?? "Faraz SMS rejected the request", {
			httpStatus: response.status,
			providerStatus: parsed.data.status,
			retryable: response.status === 429 || response.status >= 500,
			deliveryOutcome: response.ok
				? "rejected"
				: response.status === 429 ||
						(response.status >= 400 && response.status < 500 && response.status !== 408)
					? "rejected"
					: "unknown",
			retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
		});
	}
	return {
		status: parsed.data.status,
		...(message === undefined ? {} : { message }),
		...(parsed.data.data === undefined ? {} : { data: parsed.data.data }),
	};
}

export function parseFarazSmsSendResult(
	response: Response,
	rawResponse: string,
): FarazSmsSendResult {
	const payload = parseFarazSmsPayload(response, rawResponse);
	const data = parseSendData(payload.data);
	const messageId = stringValue(data.id, "id");
	const scheduled = typeof data.schedule === "string" && data.schedule.length > 0;
	return {
		provider: "farazsms",
		messageId,
		status: scheduled ? "scheduled" : "accepted",
		batchId: messageId,
		...(data.status === undefined ? {} : { providerStatus: data.status }),
		...(payload.message === undefined || payload.message === ""
			? {}
			: { providerMessage: payload.message }),
	};
}

export function parseFarazSmsLikeToLikeResult(
	response: Response,
	rawResponse: string,
): readonly FarazSmsSendResult[] {
	const payload = parseFarazSmsPayload(response, rawResponse);
	if (!Array.isArray(payload.data))
		throw new FarazSmsError("Faraz SMS response omitted peer-to-peer data");
	return payload.data.map((entry, index) => {
		const parsed = likeToLikeEntrySchema.safeParse(entry);
		if (!parsed.success) {
			throw new FarazSmsError("Faraz SMS returned an invalid peer-to-peer entry", {
				cause: parsed.error,
			});
		}
		if (typeof parsed.data === "string") {
			throw new FarazSmsError(parsed.data || "Faraz SMS rejected a peer-to-peer entry");
		}
		const data = typeof parsed.data === "number" ? { id: parsed.data } : parsed.data;
		const messageId = stringValue(data.id, "id");
		const scheduled = typeof data.schedule === "string" && data.schedule.length > 0;
		return {
			provider: "farazsms" as const,
			messageId,
			status: scheduled ? "scheduled" : "accepted",
			batchId: messageId,
			...(data.status === undefined ? {} : { providerStatus: data.status }),
			...(index === 0 && payload.message ? { providerMessage: payload.message } : {}),
		};
	});
}

export function parseFarazSmsSendRequests(
	response: Response,
	rawResponse: string,
): readonly FarazSmsSendRequest[] {
	const payload = parseFarazSmsPayload(response, rawResponse);
	const page = parseFarazSmsData(
		pagedSchema,
		payload.data,
		"Faraz SMS response omitted send-request data",
	);
	return page.data.map((value) => parseSendRequest(value));
}

export function parseFarazSmsSendRequest(
	response: Response,
	rawResponse: string,
): FarazSmsSendRequest {
	const payload = parseFarazSmsPayload(response, rawResponse);
	if (isRecord(payload.data) && "sendRequest" in payload.data) {
		const detail = parseFarazSmsData(
			sendRequestDetailSchema,
			payload.data,
			"Faraz SMS response omitted send-request data",
		);
		return parseSendRequest(detail.sendRequest);
	}
	return parseSendRequest(payload.data);
}

export function parseFarazSmsSendRequestItems(
	response: Response,
	rawResponse: string,
): readonly FarazSmsSendRequestItem[] {
	const payload = parseFarazSmsPayload(response, rawResponse);
	const page = parseFarazSmsData(
		pagedSchema,
		payload.data,
		"Faraz SMS response omitted send-request item data",
	);
	return page.data.map((value) => {
		const entry = parseFarazSmsData(
			sendRequestItemSchema,
			value,
			"Faraz SMS returned an invalid send-request item",
		);
		return {
			id: stringValue(entry.id, "id"),
			requestId: stringValue(entry.request_id, "request_id"),
			recipient: stringValue(entry.destination, "destination"),
			status: entry.status,
			...(typeof entry.text === "string" ? { message: entry.text } : {}),
			...(typeof entry.status_text === "string" ? { statusText: entry.status_text } : {}),
		};
	});
}

export function parseFarazSmsInbox(
	response: Response,
	rawResponse: string,
): FarazSmsInboxPage {
	const payload = parseFarazSmsPayload(response, rawResponse);
	const page = parseFarazSmsData(
		pagedSchema,
		payload.data,
		"Faraz SMS response omitted inbox data",
	);
	const items = page.data.map((value, index) => parseInboxMessage(value, index));
	return {
		items,
		...(page.current_page === undefined ? {} : { pageNumber: page.current_page }),
		...(page.per_page === undefined ? {} : { pageSize: page.per_page }),
	};
}

function parseSendData(value: unknown): z.output<typeof sendDataSchema> {
	if (typeof value === "number" || typeof value === "string") {
		return { id: value };
	}
	return parseFarazSmsData(sendDataSchema, value, "Faraz SMS response omitted send data");
}

function parseSendRequest(value: unknown): FarazSmsSendRequest {
	const entry = parseFarazSmsData(
		sendRequestSchema,
		value,
		"Faraz SMS returned an invalid send request",
	);
	const lineNumber =
		entry.line?.number === undefined
			? undefined
			: stringValue(entry.line.number, "line.number");
	return {
		id: stringValue(entry.id, "id"),
		type: entry.type,
		status: entry.status,
		...(entry.schedule === undefined ? {} : { schedule: entry.schedule }),
		...(entry.sent_text === undefined ? {} : { sentText: entry.sent_text }),
		...(lineNumber === undefined ? {} : { lineNumber }),
	};
}

function parseInboxMessage(value: unknown, index: number): FarazSmsReceivedMessage {
	const entry = parseFarazSmsData(
		inboxMessageSchema,
		value,
		"Faraz SMS returned an invalid inbox message",
	);
	const receivedAt = entry.recievedAt ?? entry.receivedAt;
	const date = receivedAt === undefined ? undefined : Date.parse(receivedAt);
	return {
		messageId:
			entry.id === undefined
				? `${stringValue(entry.from, "from")}:${receivedAt ?? String(index)}`
				: stringValue(entry.id, "id"),
		message: entry.text,
		sender: stringValue(entry.from, "from"),
		recipient: stringValue(entry.to, "to"),
		...(date === undefined || Number.isNaN(date)
			? {}
			: { date: Math.floor(date / 1_000) }),
	};
}

function parseFarazSmsData<TSchema extends z.ZodType>(
	schema: TSchema,
	value: unknown,
	message: string,
): z.output<TSchema> {
	const result = schema.safeParse(value);
	if (!result.success) throw new FarazSmsError(message, { cause: result.error });
	return result.data;
}

function stringValue(value: unknown, field: string): string {
	const result =
		typeof value === "string" || typeof value === "number" ? String(value) : undefined;
	if (!result) throw new FarazSmsError(`Faraz SMS response omitted ${field}`);
	return result;
}

function messageValue(value: unknown): string | undefined {
	if (typeof value === "string") return value;
	if (Array.isArray(value)) {
		const parts = value.filter((item): item is string => typeof item === "string");
		return parts.length === 0 ? undefined : parts.join("; ");
	}
	return undefined;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
