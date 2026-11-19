
import { parsePhoneNumberFromString } from "libphonenumber-js/max";

const toResult = (parsed) => {
  if (!parsed || !parsed.isValid()) return null;

  return {
    digits: parsed.number.slice(1),
    e164: parsed.number,
    countryCode: `+${parsed.countryCallingCode}`,
    nationalNumber: String(parsed.nationalNumber),
    iso: parsed.country || null,
  };
};

const tryParse = (value, iso) => {
  try {
    return toResult(parsePhoneNumberFromString(value, iso));
  } catch {
    return null;
  }
};

// Validate user input using the selected country.
export const parsePhone = (phone, country) => {
  if (phone === undefined || phone === null) return null;

  const raw = String(phone).trim();
  const digits = raw.replace(/\D/g, "");

  if (!digits) return null;

  const iso =
    typeof country === "string" &&
    /^[a-zA-Z]{2}$/.test(country.trim())
      ? country.trim().toUpperCase()
      : undefined;

  // Complete international number.
  if (raw.startsWith("+")) {
    const parsed = tryParse(raw);

    if (!parsed) return null;

    // Reject if the selected country doesn't match the number.
    if (iso && parsed.iso !== iso) return null;

    return parsed;
  }

  // When a country is selected, validate only against that country.
  // Do not reinterpret invalid numbers as another country's number.
  if (iso) {
    return tryParse(raw, iso);
  }

  // Legacy clients without a country field:
  // Preserve existing Indian local-number support.
  if (
    digits.length === 10 ||
    (digits.length === 11 && digits.startsWith("0"))
  ) {
    const indian = tryParse(raw, "IN");
    if (indian) return indian;
  }

  // Legacy international format containing calling code without "+".
  return tryParse(`+${digits}`);
};

// Parse canonical database phone numbers.
export const parseStoredPhone = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "");

  if (!digits) return null;

  return (
    tryParse(`+${digits}`) ||
    (digits.length === 10 ? tryParse(digits, "IN") : null)
  );
};

// Full-number variants.
export const getFullPhoneVariants = (phone) => {
  const parsed = parseStoredPhone(phone);

  if (!parsed) return [];

  return [parsed.digits, parsed.e164];
};

// Preserve legacy Indian database lookup formats.
export const getPhoneVariants = (phone) => {
  const parsed = parseStoredPhone(phone);

  if (!parsed) return [];

  const variants = [parsed.digits, parsed.e164];

  if (parsed.countryCode === "+91") {
    variants.push(
      parsed.nationalNumber,
      `0${parsed.nationalNumber}`
    );
  }

  return [...new Set(variants)];
};
