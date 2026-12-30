import axios from "axios";
const client = axios.create({
  baseURL: (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, ""),
  timeout: 60000,
});
export async function get(path, params, signal) {
  const response = await client.get(`/api/${path}/`, { params, signal });
  return response.data;
}
export const errorMessage = (error) =>
  error.response?.data?.error ||
  "Could not reach the music server. Check that Django is running and try again.";
