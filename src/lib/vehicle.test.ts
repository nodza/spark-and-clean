import { describe, expect, it } from "vitest";
import {
  compactVehicleFromDisplay,
  formatAssignedDriverLine,
  formatVehicleCompact,
  formatVehicleFull,
  mergeJobVehiclesFromDetail,
  mongoDuplicateField,
  nextVehicleAssignments,
  overlayDriverVehicle,
  plateUniqueKey,
  platesClash,
  resolveJobVehicles,
  sanitizeVehicleAssign,
  sanitizeVehicleCreate,
  sanitizeVehiclePatch,
  vehicleConflictMessage,
} from "@/lib/vehicle";

describe("vehicle display", () => {
  it("formats full and compact labels for the seeded bakkies", () => {
    expect(formatVehicleFull("Nissan NP200", "CA 123-456")).toBe(
      "Nissan NP200 (CA 123-456)"
    );
    expect(formatVehicleCompact("Nissan NP200", "CA 123-456")).toBe(
      "NP200 CA 123-456"
    );
    expect(formatVehicleCompact("Toyota Hilux", "CA 987-654")).toBe(
      "Hilux CA 987-654"
    );
  });

  it("shows driver · vehicle on jobs without a job-level vehicleId", () => {
    expect(
      formatAssignedDriverLine("Thabo Mbeki", {
        label: "Nissan NP200",
        plate: "CA 123-456",
      })
    ).toBe("Thabo · NP200 CA 123-456");
    expect(
      formatAssignedDriverLine("Thabo", "Nissan NP200 (CA 123-456)")
    ).toBe("Thabo · NP200 CA 123-456");
    expect(formatAssignedDriverLine("Thabo")).toBe("Thabo");
  });

  it("lists every day-log vehicle, not only the first", () => {
    expect(
      formatAssignedDriverLine("Thabo", [
        { label: "Nissan NP200", plate: "CA 123-456" },
        { label: "Toyota Quantum", plate: "CA 555-001" },
      ])
    ).toBe("Thabo · NP200 CA 123-456 · Quantum CA 555-001");
  });

  it("prefers day-log vehicles over the standing register", () => {
    expect(
      resolveJobVehicles(
        [{ label: "Toyota Quantum", plate: "CA 555-001" }],
        { label: "Nissan NP200", plate: "CA 123-456" }
      )
    ).toEqual([{ label: "Toyota Quantum", plate: "CA 555-001" }]);
    expect(
      resolveJobVehicles([], { label: "Nissan NP200", plate: "CA 123-456" })
    ).toEqual({ label: "Nissan NP200", plate: "CA 123-456" });
    expect(resolveJobVehicles([], null)).toBeNull();
  });

  it("keeps detail day vehicles on a newer list row for the same driver and day", () => {
    const listRow = {
      assignedDriverId: "driver_sipho",
      collectionDate: "2026-10-26",
      updatedAt: "2026-10-26T12:00:00.000Z",
    };
    const detail = {
      assignedDriverId: "driver_sipho",
      collectionDate: "2026-10-26",
      updatedAt: "2026-10-26T11:00:00.000Z",
      dayVehicles: [{ label: "Toyota Quantum", plate: "CA 555-001" }],
      standingVehicle: { label: "Nissan NP200", plate: "CA 123-456" },
    };
    expect(mergeJobVehiclesFromDetail(listRow, detail)).toEqual({
      ...listRow,
      dayVehicles: detail.dayVehicles,
      standingVehicle: detail.standingVehicle,
    });
  });

  it("does not copy another driver's day vehicles onto a newer list row", () => {
    const listRow = {
      assignedDriverId: "driver_thabo",
      collectionDate: "2026-10-26",
      updatedAt: "2026-10-26T12:00:00.000Z",
    };
    const detail = {
      assignedDriverId: "driver_sipho",
      collectionDate: "2026-10-26",
      updatedAt: "2026-10-26T11:00:00.000Z",
      dayVehicles: [{ label: "Toyota Quantum", plate: "CA 555-001" }],
      standingVehicle: { label: "Nissan NP200", plate: "CA 123-456" },
    };
    expect(mergeJobVehiclesFromDetail(listRow, detail)).toEqual(listRow);
    expect(
      mergeJobVehiclesFromDetail(
        {
          ...listRow,
          assignedDriverId: "driver_sipho",
          collectionDate: "2026-10-27",
        } as typeof detail,
        detail
      )
    ).toEqual({
      ...listRow,
      assignedDriverId: "driver_sipho",
      collectionDate: "2026-10-27",
    });
  });

  it("compacts a legacy driver.vehicle string", () => {
    expect(compactVehicleFromDisplay("Nissan NP200 (CA 123-456)")).toBe(
      "NP200 CA 123-456"
    );
  });
});

describe("nextVehicleAssignments", () => {
  const fleet = [
    { id: "v1", assignedDriverId: "driver_a" },
    { id: "v2", assignedDriverId: "driver_b" },
    { id: "v3", assignedDriverId: null },
  ];

  it("clears the previous driver when a bakkie moves", () => {
    expect(nextVehicleAssignments(fleet, "v1", "driver_b")).toEqual([
      { id: "v1", assignedDriverId: "driver_b" },
      { id: "v2", assignedDriverId: null },
      { id: "v3", assignedDriverId: null },
    ]);
  });

  it("unassigns without touching other rows", () => {
    expect(nextVehicleAssignments(fleet, "v1", null)).toEqual([
      { id: "v1", assignedDriverId: null },
      { id: "v2", assignedDriverId: "driver_b" },
      { id: "v3", assignedDriverId: null },
    ]);
  });
});

describe("sanitizeVehicleCreate / assign", () => {
  it("normalizes label and plate", () => {
    expect(
      sanitizeVehicleCreate({
        label: "  Nissan   NP200 ",
        plate: "ca 123-456",
        assignedDriverId: "driver_1",
      })
    ).toEqual({
      ok: true,
      label: "Nissan NP200",
      plate: "CA 123-456",
      assignedDriverId: "driver_1",
    });
  });

  it("rejects empty fields", () => {
    expect(sanitizeVehicleCreate({ label: " ", plate: "CA 1" }).ok).toBe(false);
    expect(sanitizeVehicleCreate({ label: "Hilux", plate: "  " }).ok).toBe(false);
  });

  it("treats blank assignedDriverId as unassign", () => {
    expect(sanitizeVehicleAssign({ assignedDriverId: "" })).toEqual({
      ok: true,
      assignedDriverId: null,
    });
    expect(sanitizeVehicleAssign({ assignedDriverId: "driver_2" })).toEqual({
      ok: true,
      assignedDriverId: "driver_2",
    });
  });

  it("patches label and plate without requiring assignment", () => {
    expect(
      sanitizeVehiclePatch({ label: "  Ford Ranger ", plate: "ca 111-222" })
    ).toEqual({
      ok: true,
      label: "Ford Ranger",
      plate: "CA 111-222",
    });
  });
});

describe("overlayDriverVehicle", () => {
  it("never falls back to a free-text Driver.vehicle string", () => {
    const driver = {
      id: "driver_1",
      name: "Thabo Mbeki",
      vehicle: "Nissan NP200 (CA 123-456)",
    };
    expect(overlayDriverVehicle(driver, undefined).vehicle).toBeUndefined();
    expect(
      overlayDriverVehicle(driver, { label: "Toyota Hilux", plate: "CA 987-654" })
        .vehicle
    ).toBe("Toyota Hilux (CA 987-654)");
  });
});

describe("plate uniqueness", () => {
  it("treats mixed caps and spacing as the same plate", () => {
    expect(plateUniqueKey("ca 123-456")).toBe("CA123456");
    expect(plateUniqueKey("CA-123-456")).toBe("CA123456");
    expect(platesClash("ca 123-456", "CA 123-456")).toBe(true);
    expect(platesClash("CA 123-456", "CA 987-654")).toBe(false);
  });

  it("returns a clear 409 for a unique plate clash", () => {
    expect(
      vehicleConflictMessage(
        mongoDuplicateField({
          code: 11000,
          keyPattern: { plateKey: 1 },
          keyValue: { plateKey: "CA123456" },
        })
      )
    ).toEqual({
      status: 409,
      error: "A vehicle with this plate already exists",
    });
  });
});
