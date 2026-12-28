import { Platform } from "react-native";

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3333";
export const GRAPHQL_URL = `${API_URL}/api/graphql`;

/**
 * Sent with every request to the Pika server: the server skips "added elsewhere" pushes
 * for changes made in the app. Not on web, where a custom header would need CORS.
 */
export const CLIENT_HEADERS: Record<string, string> = Platform.OS === "web" ? {} : { "x-pika-client": "app" };
