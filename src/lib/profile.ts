/**
 * Validação do perfil (nome + sobrenome + e-mail + foto) — usada pelo
 * provedor antes de gravar, no servidor. Valores vazios são rejeitados
 * onde o campo é obrigatório (nome, sobrenome, e-mail); na foto, string
 * vazia vira null (limpar o campo). O e-mail é normalizado para
 * minúsculas (o login não diferencia maiúsculas/minúsculas).
 */
import type { ProfilePatch } from '@/lib/db/repository';
import { isValidEmail, normalizeEmail, normalizeName } from '@/lib/auth/password';

const MAX_FIRST_NAME = 40;
const MAX_LAST_NAME = 60;
const MAX_EMAIL = 120;
/** Data URI da foto comprimida: ~700 mil caracteres (~500 KB binários). */
const MAX_PHOTO_LENGTH = 700_000;
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/** Normaliza o patch (trim, e-mail em minúsculas, '' → null na foto) ou
 * lança erro amigável (pt-BR, sem detalhe técnico) quando algo é inválido. */
export function validateProfilePatch(patch: ProfilePatch): ProfilePatch {
  const out: ProfilePatch = {};

  if (patch.firstName !== undefined) {
    if (patch.firstName === null) {
      throw new Error('Informe seu nome.');
    }
    const name = normalizeName(patch.firstName);
    if (!name) throw new Error('Informe seu nome.');
    if (name.length > MAX_FIRST_NAME) {
      throw new Error('O nome é muito longo (máximo de 40 caracteres).');
    }
    out.firstName = name;
  }

  if (patch.lastName !== undefined) {
    if (patch.lastName === null) {
      throw new Error('Informe seu sobrenome.');
    }
    const name = normalizeName(patch.lastName);
    if (!name) throw new Error('Informe seu sobrenome.');
    if (name.length > MAX_LAST_NAME) {
      throw new Error('O sobrenome é muito longo (máximo de 60 caracteres).');
    }
    out.lastName = name;
  }

  if (patch.email !== undefined) {
    if (patch.email === null) {
      throw new Error('Informe seu e-mail.');
    }
    const email = normalizeEmail(patch.email);
    if (!email) throw new Error('Informe seu e-mail.');
    if (email.length > MAX_EMAIL) {
      throw new Error('O e-mail é muito longo (máximo de 120 caracteres).');
    }
    if (!isValidEmail(email)) {
      throw new Error('Informe um e-mail válido.');
    }
    out.email = email;
  }

  if (patch.photoUrl !== undefined) {
    if (patch.photoUrl === null) {
      out.photoUrl = null;
    } else if (
      typeof patch.photoUrl !== 'string' ||
      !PHOTO_RE.test(patch.photoUrl) ||
      patch.photoUrl.length > MAX_PHOTO_LENGTH
    ) {
      throw new Error('A foto não é válida ou é grande demais. Escolha outra imagem.');
    } else {
      out.photoUrl = patch.photoUrl;
    }
  }

  return out;
}
