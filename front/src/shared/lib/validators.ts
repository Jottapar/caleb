// Las mismas reglas que valida el backend (app/core/validators.py). El backend es la
// regla; esto sirve para avisar antes de enviar.
export const EMAIL_FORMAT = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
// [0-9] y no \d: \d tambien acepta digitos de otros alfabetos.
export const DIGITS_ONLY = /^[0-9]+$/;
