import { renderHook, waitFor } from "@testing-library/react-native";
import {
  Contact,
  PermissionStatus,
  getPermissionsAsync,
  requestPermissionsAsync,
} from "expo-contacts";

import { useContactPhoto } from "@/lib/contacts/contact-photo.android";

import { queryWrapper } from "@test/query";

const mockGetImage = jest.fn<Promise<string | null>, []>();

jest.mock("expo-contacts", () => ({
  PermissionStatus: { GRANTED: "granted", DENIED: "denied" },
  Contact: jest.fn().mockImplementation(() => ({ getImage: mockGetImage })),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
}));

beforeEach(() => jest.clearAllMocks());

const allow = (granted: boolean) =>
  jest.mocked(getPermissionsAsync).mockResolvedValue({
    granted,
    status: granted ? PermissionStatus.GRANTED : PermissionStatus.DENIED,
    canAskAgain: true,
    expires: "never",
  });

const photoOf = async (contactId: string | null) => {
  const { result } = await renderHook(() => useContactPhoto(contactId), {
    wrapper: queryWrapper(),
  });

  return result;
};

it("reads the linked contact's photo from the phone", async () => {
  allow(true);
  mockGetImage.mockResolvedValue("content://contacts/42/photo");

  const result = await photoOf("42");

  await waitFor(() => expect(result.current).toBe("content://contacts/42/photo"));
  expect(Contact).toHaveBeenCalledWith("42");
});

it("shows no photo when the contact is gone", async () => {
  allow(true);
  mockGetImage.mockRejectedValue(new Error("contact not found"));

  const result = await photoOf("42");

  await waitFor(() => expect(mockGetImage).toHaveBeenCalled());
  expect(result.current).toBeNull();
});

it("shows no photo without contacts permission, and never asks for it", async () => {
  allow(false);

  const result = await photoOf("42");

  await waitFor(() => expect(getPermissionsAsync).toHaveBeenCalled());
  expect(result.current).toBeNull();
  expect(requestPermissionsAsync).not.toHaveBeenCalled();
  expect(mockGetImage).not.toHaveBeenCalled();
});

it("reads nothing for a person typed in by hand", async () => {
  const result = await photoOf(null);

  expect(result.current).toBeNull();
  expect(getPermissionsAsync).not.toHaveBeenCalled();
});
