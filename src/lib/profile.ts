/**
 * Validação do perfil (foto + nome de exibição + nome de usuário +
 * empresa) — usada pelo provedor antes de gravar, no servidor. Valores
 * vazios são rejeitados onde o campo é obrigatório (nome de exibição);
 * nos campos opcionais, string vazia vira null (limpar o campo).
 */
import type { ProfilePatch } from '@/lib/db/repository';

const MAX_DISPLAY_NAME = 80;
const MAX_USERNAME = 40;
const MAX_COMPANY = 80;
/** Data URI da foto comprimida: ~700 mil caracteres (~500 KB binários). */
const MAX_PHOTO_LENGTH = 700_000;
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/** Normaliza o patch (trim, '' → null nos opcionais) ou lança erro
 * amigável (pt-BR, sem detalhe técnico) quando algo é inválido. */
export function validateProfilePatch(patch: ProfilePatch): ProfilePatch {
  const out: ProfilePatch = {};

  if (patch.displayName !== undefined) {
    if (patch.displayName === null) {
      throw new Error('Informe um nome de exibição.');
    }
    const name = patch.displayName.trim();
    if (!name) throw new Error('Informe um nome de exibição.');
    if (name.length > MAX_DISPLAY_NAME) {
      throw new Error('O nome de exibição é muito longo (máximo de 80 caracteres).');
    }
    out.displayName = name;
  }

  if (patch.username !== undefined) {
    if (patch.username === null) {
      out.username = null;
    } else {
      const username = patch.username.trim().replace(/\s/g, '');
      if (!username) {
        out.username = null;
      } else if (username.length > MAX_USERNAME) {
        throw new Error('O nome de usuário é muito longo (máximo de 40 caracteres).');
      } else {
        out.username = username;
      }
    }
  }

  if (patch.company !== undefined) {
    if (patch.company === null) {
      out.company = null;
    } else {
      const company = patch.company.trim();
      if (!company) {
        out.company = null;
      } else if (company.length > MAX_COMPANY) {
        throw new Error('O nome da empresa é muito longo (máximo de 80 caracteres).');
      } else {
        out.company = company;
      }
    }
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
