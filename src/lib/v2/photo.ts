/**
 * Foto do perfil — compressão no cliente.
 *
 * A foto é guardada no banco como data URI (coluna users.photoUrl, TEXT).
 * Para não estourar a coluna nem o corpo da requisição, a imagem é
 * reduzida antes de enviar: no máximo 256 px no lado maior, JPEG com
 * qualidade 0.82 (fotos de rosto nessa resolução ficam em dezenas de KB).
 * PNG com transparência vira JPEG sobre fundo branco.
 */

/** Lado maior máximo da foto guardada (px). */
export const PROFILE_PHOTO_MAX_PX = 256;
/** Qualidade JPEG da foto guardada. */
export const PROFILE_PHOTO_QUALITY = 0.82;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível ler a imagem.'));
    };
    img.src = url;
  });
}

/**
 * Recebe um arquivo de imagem e devolve a data URI JPEG comprimida, ou
 * null quando o arquivo não é imagem. Lança erro amigável quando a imagem
 * não pode ser lida.
 */
export async function fileToProfilePhoto(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/')) return null;
  const img = await loadImage(file);
  const scale = Math.min(1, PROFILE_PHOTO_MAX_PX / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Não foi possível processar a imagem.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', PROFILE_PHOTO_QUALITY);
}
