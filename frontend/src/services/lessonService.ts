import { apiClient as API } from "./api";

export const getAllLessons = async () => {
  const { data } = await API.get("/lessons", { timeout: 30000 });
  return data;
};

export const getLessonById = async (id: string) => {
  const { data } = await API.get(`/lessons/${id}`, { timeout: 20000 });
  return data;
};