import {
  PinpointSMSVoiceV2Client,
  SendTextMessageCommand,
} from "@aws-sdk/client-pinpoint-sms-voice-v2";
import { parsePhoneNumberFromString } from "libphonenumber-js";

import ApiError from "./ApiError.js";

const SUPPORTED_SMS_COUNTRIES = Object.freeze([
  "BH",
  "SA",
  "AE",
  "KW",
  "OM",
  "QA",
]);
const SHARED_ROUTE_COUNTRIES = Object.freeze(["OM"]);
const MESSAGE_CENTRAL_BASE_URL = "https://cpaas.messagecentral.com";
const MESSAGE_CENTRAL_TOKEN_TTL_MS = 45 * 60 * 1000;
const MESSAGE_CENTRAL_REQUEST_TIMEOUT_MS = 15000;

let smsClient;
let messageCentralTokenCache = null;

const getEnvValue = (name) => String(process.env[name] || "").trim();

const getMessageCentralConfig = () => {
  const customerId = getEnvValue("MESSAGE_CENTRAL_CUSTOMER_ID");
  const email = getEnvValue("MESSAGE_CENTRAL_EMAIL");
  const key = getEnvValue("MESSAGE_CENTRAL_KEY");

  if (!customerId || !email || !key) {
    return null;
  }

  return {
    baseUrl: getEnvValue("MESSAGE_CENTRAL_BASE_URL") || MESSAGE_CENTRAL_BASE_URL,
    customerId,
    email,
    key,
    country: getEnvValue("MESSAGE_CENTRAL_COUNTRY"),
  };
};

export const isMessageCentralConfigured = () => Boolean(getMessageCentralConfig());

const buildMessageCentralUrl = (baseUrl, path, params) => {
  const url = new URL(path, baseUrl);

  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  return url;
};

const getMessageCentralErrorCode = (body) =>
  String(
    body?.responseCode ||
      body?.statusCode ||
      body?.code ||
      body?.data?.responseCode ||
      body?.data?.statusCode ||
      "",
  ).trim();

const createMessageCentralError = (body, fallbackMessage) => {
  const code = getMessageCentralErrorCode(body);

  if (code === "702") return ApiError(400, "Invalid OTP");
  if (code === "705") return ApiError(400, "OTP has expired");
  if (code === "409" || code === "506") {
    return ApiError(429, "Please wait before requesting a new OTP");
  }
  if (code === "800") {
    return ApiError(429, "Too many OTP attempts. Please try again later");
  }

  return ApiError(502, fallbackMessage);
};

const requestMessageCentral = async ({ path, method = "GET", params, headers }) => {
  if (typeof fetch !== "function") {
    throw ApiError(500, "SMS service requires Node.js fetch support");
  }

  const config = getMessageCentralConfig();

  if (!config) {
    throw ApiError(500, "SMS service is not configured");
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    MESSAGE_CENTRAL_REQUEST_TIMEOUT_MS,
  );
  const url = buildMessageCentralUrl(config.baseUrl, path, params);

  try {
    const response = await fetch(url, {
      method,
      headers: {
        Accept: "application/json",
        ...(method !== "GET" ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      signal: controller.signal,
    });
    const text = await response.text();
    const body = text ? JSON.parse(text) : {};
    const responseCode = getMessageCentralErrorCode(body);
    const apiStatus = String(body?.status || body?.message || "").toLowerCase();
    const isFailureResponseCode = responseCode && responseCode !== "200";
    const isFailureStatus =
      apiStatus && !["success", "200"].includes(apiStatus) && responseCode !== "200";

    if (!response.ok || isFailureResponseCode || isFailureStatus) {
      console.error("[sms.service.js: requestMessageCentral]", {
        path,
        method,
        status: response.status,
        statusText: response.statusText,
        responseCode,
        apiStatus,
      });
      throw createMessageCentralError(body, "MessageCentral request failed");
    }

    return body;
  } catch (error) {
    if (error?.statusCode) throw error;

    console.error("[sms.service.js: requestMessageCentral]", {
      path,
      method,
      errorName: error?.name,
    });

    throw ApiError(502, "Unable to contact SMS provider at this time");
  } finally {
    clearTimeout(timeout);
  }
};

const getMessageCentralAuthToken = async (destinationCountryCode) => {
  const config = getMessageCentralConfig();

  if (!config) {
    throw ApiError(500, "SMS service is not configured");
  }

  const authCountry = config.country || destinationCountryCode;

  if (
    messageCentralTokenCache?.token &&
    messageCentralTokenCache.country === authCountry &&
    messageCentralTokenCache.expiresAt > Date.now()
  ) {
    return messageCentralTokenCache.token;
  }

  const response = await requestMessageCentral({
    path: "/auth/v1/authentication/token",
    params: {
      customerId: config.customerId,
      email: config.email,
      key: config.key,
      scope: "NEW",
      country: authCountry,
    },
  });
  const token = response?.data?.token || response?.token;

  if (!token) {
    throw ApiError(502, "SMS provider did not return an auth token");
  }

  messageCentralTokenCache = {
    token,
    country: authCountry,
    expiresAt: Date.now() + MESSAGE_CENTRAL_TOKEN_TTL_MS,
  };

  return token;
};

const normalizeMessageCentralCountryCode = (countryCode) =>
  String(countryCode || "").replace(/\D/g, "");

const normalizeMessageCentralMobileNumber = (phone) =>
  String(phone || "").replace(/\D/g, "");

const createSmsClient = () => {
  const region = getEnvValue("AWS_REGION");

  if (!region) {
    throw ApiError(500, "SMS service is not configured");
  }

  const accessKeyId = getEnvValue("AWS_ACCESS_KEY_ID");
  const secretAccessKey = getEnvValue("AWS_SECRET_ACCESS_KEY");

  const clientConfig = { region };

  if (accessKeyId && secretAccessKey) {
    clientConfig.credentials = {
      accessKeyId,
      secretAccessKey,
    };
  }

  return new PinpointSMSVoiceV2Client(clientConfig);
};

const getSmsClient = () => {
  if (!smsClient) {
    smsClient = createSmsClient();
  }

  return smsClient;
};

export const maskPhoneNumber = (phoneNumber = "") => {
  const normalized = String(phoneNumber).replace(/[^\d+]/g, "");
  const hasPlus = normalized.startsWith("+");
  const digits = normalized.replace(/\D/g, "");

  if (digits.length <= 4) {
    return hasPlus ? "+****" : "****";
  }

  const visiblePrefix = digits.slice(
    0,
    Math.min(3, digits.length - 2)
  );
  const visibleSuffix = digits.slice(-2);
  const maskedLength = Math.max(
    digits.length - visiblePrefix.length - 2,
    4
  );

  return `${hasPlus ? "+" : ""}${visiblePrefix}${"*".repeat(maskedLength)}${visibleSuffix}`;
};

export const resolveSmsDestinationCountry = (destinationPhoneNumber) => {
  const parsedPhone = parsePhoneNumberFromString(
    String(destinationPhoneNumber || "")
  );

  if (!parsedPhone?.isValid() || !parsedPhone.number || !parsedPhone.country) {
    throw ApiError(400, "Please provide a valid E.164 phone number");
  }

  const countryIso = parsedPhone.country.toUpperCase();



  return {
    countryIso,
    e164PhoneNumber: parsedPhone.number,
  };
};

const getDefaultOriginationIdentity = () =>
  getEnvValue("AWS_SMS_PHONE_POOL_ID");

const resolveOriginationIdentity = (countryIso) => {
  if (!SHARED_ROUTE_COUNTRIES.includes(countryIso)) {
    const countrySpecificOriginator = getEnvValue(
      `AWS_SMS_ORIGINATOR_${countryIso}`
    );

    if (countrySpecificOriginator) {
      return countrySpecificOriginator;
    }
  }

  const defaultOriginator = getDefaultOriginationIdentity();

  if (defaultOriginator) {
    return defaultOriginator;
  }

  throw ApiError(500, "SMS service is not configured");
};

export const sendTransactionalSms = async ({
  destinationPhoneNumber,
  messageContent,
}) => {
  const trimmedMessage = String(messageContent || "").trim();

  if (!trimmedMessage) {
    throw ApiError(400, "SMS message content is required");
  }

  const { countryIso, e164PhoneNumber } =
    resolveSmsDestinationCountry(destinationPhoneNumber);
  const originationIdentity = resolveOriginationIdentity(countryIso);
  const configurationSetName = getEnvValue("AWS_SMS_CONFIGURATION_SET_NAME");

  try {
    const response = await getSmsClient().send(
      new SendTextMessageCommand({
        DestinationPhoneNumber: e164PhoneNumber,
        MessageBody: trimmedMessage,
        MessageType: "TRANSACTIONAL",
        OriginationIdentity: originationIdentity,
        ...(configurationSetName
          ? { ConfigurationSetName: configurationSetName }
          : {}),
      })
    );

    return response.MessageId;
  } catch (error) {
    console.error("[sms.service.js: sendTransactionalSms]", {
      destinationPhoneNumber: maskPhoneNumber(e164PhoneNumber),
      countryIso,
      errorName: error?.name,
    });

    throw ApiError(502, "Unable to send SMS at this time");
  }
};

export const sendMessageCentralOtp = async ({
  countryCode,
  phone,
  otpLength = 6,
}) => {
  const config = getMessageCentralConfig();
  const normalizedCountryCode = normalizeMessageCentralCountryCode(countryCode);
  const normalizedPhone = normalizeMessageCentralMobileNumber(phone);

  if (!normalizedCountryCode || !normalizedPhone) {
    throw ApiError(400, "Phone number is required");
  }

  const authToken = await getMessageCentralAuthToken(normalizedCountryCode);
  const response = await requestMessageCentral({
    path: "/verification/v3/send",
    method: "POST",
    params: {
      customerId: config?.customerId,
      countryCode: normalizedCountryCode,
      flowType: "SMS",
      mobileNumber: normalizedPhone,
      otpLength,
    },
    headers: {
      authToken,
    },
  });
  const verificationId =
    response?.data?.verificationId || response?.data?.verficationId;

  if (!verificationId) {
    throw ApiError(502, "SMS provider did not return a verification id");
  }

  return {
    verificationId,
  };
};

export const verifyMessageCentralOtp = async ({
  countryCode,
  verificationId,
  otp,
}) => {
  const normalizedCountryCode = normalizeMessageCentralCountryCode(countryCode);

  if (!verificationId) {
    throw ApiError(400, "Please request a new OTP");
  }

  const authToken = await getMessageCentralAuthToken(normalizedCountryCode);
  const response = await requestMessageCentral({
    path: "/verification/v3/validateOtp",
    params: {
      verificationId,
      code: otp,
    },
    headers: {
      authToken,
    },
  });
  const providerStatus = String(response?.data?.verificationStatus || "").toUpperCase();
  const responseCode = getMessageCentralErrorCode(response);
  const isValid =
    response?.data?.isValid === true ||
    providerStatus === "VERIFICATION_COMPLETED" ||
    responseCode === "200";

  if (!isValid) {
    throw ApiError(400, "Invalid OTP");
  }

  return true;
};