import type { DatabaseService } from '../database/database.service';
import { ApiError } from '../common/api-error';

export async function assertMediaAllowed(db: DatabaseService, userId: string) {
  const result = await db.query(
    "SELECT 1 FROM user_settings WHERE user_id=$1 AND settings->>'media'='true'",
    [userId],
  );
  if (!result.rowCount)
    throw new ApiError(
      'MEDIA_DISABLED',
      '尚未授权照片与视频上传，请在我的 → 授权与隐私中开启。',
      403,
    );
}
