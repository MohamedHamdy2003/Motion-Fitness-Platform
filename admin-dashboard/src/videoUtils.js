import { compressImageFile } from './imageCompress';

export const MAX_VIDEO_UPLOAD_BYTES = 50 * 1024 * 1024;
export const RECOMMENDED_MAX_DURATION_SECONDS = 30;

export function isMp4File(file) {
  if (!file) return false;
  if (file.type === 'video/mp4') return true;
  return /\.mp4$/i.test(file.name || '');
}

export function defaultTitleFromFilename(filename) {
  return String(filename || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

export async function inspectVideoFile(file) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.src = url;

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 8000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error('decode-error'));
      };
    });

    const durationSeconds =
      Number.isFinite(video.duration) && video.duration > 0
        ? Number(video.duration.toFixed(2))
        : null;
    const width = video.videoWidth > 0 ? Math.round(video.videoWidth) : null;
    const height = video.videoHeight > 0 ? Math.round(video.videoHeight) : null;

    let thumbnailBlob = null;
    if (width && height) {
      try {
        const seekTime = durationSeconds
          ? Math.min(1, Math.max(0.1, durationSeconds * 0.2))
          : 0;
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 3500);
          const done = () => {
            clearTimeout(timer);
            resolve();
          };
          video.onseeked = done;
          video.onerror = done;
          try {
            video.currentTime = seekTime;
          } catch {
            done();
          }
        });

        const scale = Math.min(1, 720 / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const webp = await new Promise((resolve) =>
            canvas.toBlob(resolve, 'image/webp', 0.84),
          );
          if (webp && webp.size > 0) {
            thumbnailBlob = webp;
          } else {
            const jpeg = await new Promise((resolve) =>
              canvas.toBlob(resolve, 'image/jpeg', 0.86),
            );
            if (jpeg && jpeg.size > 0) thumbnailBlob = jpeg;
          }
        }
      } catch {
        thumbnailBlob = null;
      }
    }

    return { durationSeconds, width, height, thumbnailBlob };
  } catch {
    return {
      durationSeconds: null,
      width: null,
      height: null,
      thumbnailBlob: null,
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

function putBlobWithProgress(url, blob, mime, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.setRequestHeader('Content-Type', mime);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(
          Math.min(100, Math.round((event.loaded / event.total) * 100)),
        );
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error('فشل رفع الملف إلى مساحة التخزين السحابي.'));
      }
    };
    xhr.onerror = () =>
      reject(new Error('تعذر الاتصال بمساحة التخزين السحابي أثناء الرفع.'));
    xhr.onabort = () => reject(new Error('تم إلغاء عملية الرفع.'));
    xhr.send(blob);
  });
}

export async function uploadLibraryImageAsset(
  api,
  fileOrBlob,
  { maxDimension = 1280, quality = 0.86 } = {},
) {
  const prepared = await compressImageFile(fileOrBlob, {
    maxDimension,
    quality,
  });
  const intent = await api('/admin/media/upload-intents', {
    method: 'POST',
    body: { mime: prepared.mime, size: prepared.size },
  });
  try {
    const uploadRes = await fetch(intent.uploadUrl, {
      method: intent.method || 'PUT',
      headers: { 'Content-Type': prepared.mime },
      body: prepared.blob,
    });
    if (!uploadRes.ok) {
      throw new Error('فشل رفع الصورة إلى مساحة التخزين السحابي.');
    }
    const finalized = await api(`/admin/media/${intent.id}/finalize`, {
      method: 'POST',
      body: {},
    });
    return {
      ...finalized,
      originalSize: fileOrBlob.size,
      finalSize: finalized.size ?? prepared.size,
    };
  } catch (error) {
    await api(`/admin/media/${intent.id}`, {
      method: 'DELETE',
      body: {},
    }).catch(() => {});
    throw error;
  }
}

export async function uploadLibraryVideo(
  api,
  {
    file,
    title,
    description = '',
    muscleGroups = [],
    equipment = [],
    durationSeconds = null,
    width = null,
    height = null,
    thumbnailBlob = null,
    onStage,
    onProgress,
  },
) {
  if (!isMp4File(file)) {
    throw new Error('يرجى اختيار ملف فيديو بصيغة MP4 فقط.');
  }
  if (!file.size || file.size > MAX_VIDEO_UPLOAD_BYTES) {
    throw new Error('حجم الفيديو يتجاوز الحد الأقصى المسموح به (50 ميجابايت).');
  }
  if (durationSeconds && Number(durationSeconds) > 600) {
    throw new Error(
      'مدة الفيديو تتجاوز الحد الأقصى المسموح به (10 دقائق / 600 ثانية).',
    );
  }
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) {
    throw new Error('يرجى إدخال عنوان واضح للفيديو.');
  }

  let thumbnailMediaId = null;
  if (thumbnailBlob) {
    onStage?.('thumbnail');
    const thumb = await uploadLibraryImageAsset(api, thumbnailBlob, {
      maxDimension: 960,
      quality: 0.84,
    });
    thumbnailMediaId = thumb.id;
  }

  let createdIntentId = null;
  try {
    onStage?.('intent');
    const intentBody = {
      mime: 'video/mp4',
      size: file.size,
      title: cleanTitle,
      description: description?.trim() ? description.trim() : null,
      muscleGroups,
      equipment,
      ...(durationSeconds ? { durationSeconds } : {}),
      ...(width ? { width } : {}),
      ...(height ? { height } : {}),
      ...(thumbnailMediaId ? { thumbnailMediaId } : {}),
    };
    const intent = await api('/admin/media/upload-intents', {
      method: 'POST',
      body: intentBody,
    });
    createdIntentId = intent.id;

    onStage?.('upload');
    await putBlobWithProgress(intent.uploadUrl, file, 'video/mp4', onProgress);

    onStage?.('finalize');
    const finalized = await api(`/admin/media/${intent.id}/finalize`, {
      method: 'POST',
      body: {},
    });
    return finalized;
  } catch (err) {
    if (createdIntentId) {
      await api(`/admin/media/${createdIntentId}`, {
        method: 'DELETE',
        body: {},
      }).catch(() => undefined);
    }
    if (thumbnailMediaId) {
      await api(`/admin/media/${thumbnailMediaId}`, {
        method: 'DELETE',
        body: {},
      }).catch(() => undefined);
    }
    throw err;
  }
}
