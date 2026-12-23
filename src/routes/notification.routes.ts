import { Router } from "express";
import { verifyToken } from "../middlewares/verifyToken.js";
import { listNotifications, markAllRead, markRead } from "../services/notification.service.js";
import { toObjectId } from "../utils/objectId.js";

export const notificationRouter = Router();
notificationRouter.use(verifyToken);

notificationRouter.get("/", async (req, res) => {
  res.json({ success: true, data: await listNotifications(req.user!.objectId) });
});

notificationRouter.patch("/read-all", async (req, res) => {
  await markAllRead(req.user!.objectId);
  res.json({ success: true });
});

notificationRouter.patch("/:id/read", async (req, res) => {
  await markRead(req.user!.objectId, toObjectId(req.params.id, "notification id"));
  res.json({ success: true });
});