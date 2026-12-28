import type { SmsHttpOptions } from "./http.js";
import type {
	SmsBulkMessage,
	SmsBulkSendResult,
	SmsDeliveryStatusQuery,
	SmsPage,
	SmsReceivedMessage,
	SmsSendResult,
} from "./sms.js";

export type FarazSmsNumberFormat = "english" | "persian";

export type FarazSmsProviderOptions = Readonly<
	SmsHttpOptions & {
		apiKey: string;
		lineNumber: string | number;
		/** Digit script applied to message numbers. Defaults to `english`. */
		numberFormat?: FarazSmsNumberFormat;
	}
>;

export type FarazSmsMessage = Readonly<{
	recipient: string;
	message: string;
	sendAt?: number | Date;
	signal?: AbortSignal;
}>;

export type FarazSmsBulkMessage = Omit<SmsBulkMessage, "sender">;

export type FarazSmsTemplateMessage = Readonly<{
	recipient: string;
	/** Pattern code created in the Faraz SMS panel. */
	code: string;
	attributes: Readonly<Record<string, string>>;
	signal?: AbortSignal;
}>;

export type FarazSmsLikeToLikeMessage = Readonly<{
	recipients: readonly string[];
	messages: readonly string[];
	sendAt?: number | Date;
	signal?: AbortSignal;
}>;

export type FarazSmsSendResult = SmsSendResult &
	Readonly<{
		provider: "farazsms";
		batchId?: string;
		messageIds?: readonly (string | null)[];
	}>;

export type FarazSmsBulkSendResult = SmsBulkSendResult;

export type FarazSmsStatusQuery = SmsDeliveryStatusQuery;

export type FarazSmsSendRequestQuery = Readonly<{
	page?: number;
	limit?: number;
	search?: string;
	status?: string;
	type?: string;
	lineId?: number;
	signal?: AbortSignal;
}>;

export type FarazSmsSendRequest = Readonly<{
	id: string;
	type: string;
	status: string;
	schedule?: string | null;
	sentText?: string | null;
	lineNumber?: string;
}>;

export type FarazSmsSendRequestItem = Readonly<{
	id: string;
	requestId: string;
	recipient: string;
	message?: string;
	status: string;
	statusText?: string;
}>;

export type FarazSmsSendRequestItemQuery = Readonly<{
	page?: number;
	limit?: number;
	search?: string;
	status?: string;
	signal?: AbortSignal;
}>;

export type FarazSmsInboxQuery = Readonly<{
	page?: number;
	limit?: number;
	signal?: AbortSignal;
}>;

export type FarazSmsReceivedMessage = SmsReceivedMessage;

export type FarazSmsInboxPage = SmsPage<FarazSmsReceivedMessage>;
