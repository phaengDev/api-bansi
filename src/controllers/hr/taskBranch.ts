import { Op } from "sequelize";
import type { Response } from "express";
import type Task from "../../models/task";
import { TaskAssignee } from "../../models/taskParts";
import Users from "../../models/userModel";
import { ownPeople } from "../../utils/branchPeople";
import { acrossBranches } from "../../utils/tenant";

/**
 * ວຽກກັບບັນຊີຂອງສາຂາ: ເຫັນທຸກວຽກທີ່ກ່ຽວກັບຄົນຂອງສາຂາ (Task ຖືກກັ່ນໃນ utils/branchScope) ແຕ່ແກ້ / ປ່ຽນສະຖານະ / ລຶບ ໄດ້ສະເພາະ
 * ວຽກທີ່ຄົນຂອງສາຂາເປັນຜູ້ມອບໝາຍ / ຜູ້ສ້າງ ຫຼື ຜູ້ຮັບຜິດຊອບທຸກຄົນຢູ່ໃນສາຂາ. ວຽກລວມທີ່ສາຂາອື່ນມອບໝາຍ = ເບິ່ງ ແລະ ຄອມເມັນ.
 * admin ຫຼັກ ບໍ່ຈຳກັດ
 */
type TaskRef = Pick<Task, "_uuid" | "assigned_by_employee_id" | "createdbyid">;

/** ວຽກທີ່ບັນຊີນີ້ແກ້ໄດ້ ໃນຊຸດນີ້ */
export const manageableOf = async (tasks: TaskRef[], userId: number | null): Promise<(id: number) => boolean> => {
  const own = await ownPeople();
  if (!own) return () => true;
  const creators = [...new Set(tasks.map((task) => Number(task.createdbyid)).filter((id) => id > 0))];
  const [users, assignees] = await acrossBranches(() => Promise.all([
    creators.length ? Users.findAll({ where: { user_uuid: { [Op.in]: creators } }, attributes: ["user_uuid", "employee_id"], raw: true }) : [],
    tasks.length ? TaskAssignee.findAll({ where: { task_id: { [Op.in]: tasks.map((task) => task._uuid) } }, attributes: ["task_id", "employee_id"], raw: true }) : [],
  ]));
  const creatorOf = new Map((users as any[]).map((user) => [Number(user.user_uuid), Number(user.employee_id) || 0]));
  const people = new Map<number, number[]>();
  for (const row of assignees as any[]) people.set(Number(row.task_id), [...(people.get(Number(row.task_id)) ?? []), Number(row.employee_id)]);
  const allowed = new Set(tasks.filter((task) => {
    const team = people.get(Number(task._uuid)) ?? [];
    return own.has(Number(task.assigned_by_employee_id))
      || (!!userId && Number(task.createdbyid) === userId)
      || own.has(creatorOf.get(Number(task.createdbyid)) ?? 0)
      || (team.length > 0 && team.every((id) => own.has(id)));
  }).map((task) => Number(task._uuid)));
  return (id) => allowed.has(Number(id));
};

export const OTHER_BRANCH = "ວຽກນີ້ຜູ້ດູແລລະບົບ ຫຼື ສາຂາອື່ນເປັນຜູ້ມອບໝາຍ — ເບິ່ງ ແລະ ຄອມເມັນໄດ້ ແຕ່ແກ້ໄຂບໍ່ໄດ້";

export const canManageTask = async (task: TaskRef, userId: number | null) => (await manageableOf([task], userId))(task._uuid);

/** false = ຕອບ 403 ໃຫ້ແລ້ວ */
export const requireManage = async (res: Response, task: TaskRef, userId: number | null) => {
  if (await canManageTask(task, userId)) return true;
  res.status(403).json({ message: OTHER_BRANCH });
  return false;
};

/** ຜູ້ຮັບຜິດຊອບທີ່ບັນຊີຂອງສາຂາເລືອກ: ສະເພາະຄົນຂອງສາຂາ (ຄົນທີ່ຢູ່ໃນວຽກແລ້ວ ຢູ່ຕໍ່ໄດ້) — ຂໍ້ຄວາມຜິດພາດ ຫຼື null */
export const assigneeError = async (assigneeIds: number[], currentIds: number[]) => {
  const own = await ownPeople();
  return own && assigneeIds.some((id) => !own.has(id) && !currentIds.includes(id)) ? "ມອບໝາຍວຽກໄດ້ສະເພາະພະນັກງານຂອງສາຂາທ່ານ" : null;
};
