import { asc, desc, eq, gte, and } from "drizzle-orm";
import { getDb } from "@/db";
import { calendarEvents, photos, users } from "@/db/schema";
import { requireTeamMember } from "./permissions";
import { getUserTeam } from "./team-service";

// HOME-01: bounded summaries keep the team home fast as history grows.
export async function getTeamHome(teamId: string) {
  const { user } = await requireTeamMember(teamId);
  const db = getDb();
  const [team, eventRows, photoRows] = await Promise.all([
    getUserTeam(user, teamId),
    db.select({ event: calendarEvents, authorNickname: users.nickname })
      .from(calendarEvents)
      .innerJoin(users, eq(users.id, calendarEvents.userId))
      .where(and(eq(calendarEvents.teamId, teamId), gte(calendarEvents.endAt, Date.now())))
      .orderBy(asc(calendarEvents.startAt))
      .limit(5),
    db.select({ photo: photos, uploaderNickname: users.nickname })
      .from(photos)
      .innerJoin(users, eq(users.id, photos.userId))
      .where(eq(photos.teamId, teamId))
      .orderBy(desc(photos.createdAt))
      .limit(6),
  ]);
  return {
    team,
    upcomingEvents: eventRows.map(({ event, authorNickname }) => ({
      ...event,
      authorNickname,
      startAt: new Date(event.startAt).toISOString(),
      endAt: new Date(event.endAt).toISOString(),
      createdAt: new Date(event.createdAt).toISOString(),
      updatedAt: new Date(event.updatedAt).toISOString(),
    })),
    recentPhotos: photoRows.map(({ photo, uploaderNickname }) => {
      const base = `/api/v1/teams/${encodeURIComponent(teamId)}/photos/${encodeURIComponent(photo.id)}`;
      return {
        id: photo.id,
        teamId: photo.teamId,
        userId: photo.userId,
        uploaderNickname,
        fileSize: photo.fileSize,
        fileType: photo.fileType,
        createdAt: new Date(photo.createdAt).toISOString(),
        imageUrl: `${base}/image`,
        thumbnailUrl: `${base}/image?variant=thumbnail`,
      };
    }),
  };
}
