import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ImageSimilarityPanel from "./ImageSimilarityPanel";

function imageFile(): File {
  return new File(["x"], "art.jpg", { type: "image/jpeg" });
}

describe("ImageSimilarityPanel", () => {
  it("calls onFile once with the chosen file and clears the input", () => {
    const onFile = vi.fn();
    const { container } = render(
      <ImageSimilarityPanel compact={false} phase={null} onFile={onFile} onClose={vi.fn()} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = imageFile();

    fireEvent.change(input, { target: { files: [file] } });

    expect(onFile).toHaveBeenCalledTimes(1);
    expect(onFile).toHaveBeenCalledWith(file);
    expect(input.value).toBe("");
  });

  it("calls onFile when a file is dropped on the drop zone", () => {
    const onFile = vi.fn();
    render(<ImageSimilarityPanel compact={false} phase={null} onFile={onFile} onClose={vi.fn()} />);
    const file = imageFile();

    fireEvent.drop(screen.getByText(/Drop an image here/), { dataTransfer: { files: [file] } });

    expect(onFile).toHaveBeenCalledTimes(1);
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it("shows no results area when phase is null", () => {
    render(<ImageSimilarityPanel compact={false} phase={null} onFile={vi.fn()} onClose={vi.fn()} />);

    expect(screen.queryByText("Find same artwork")).toBeNull();
    expect(screen.queryByTitle("Close")).toBeNull();
  });

  it("shows the results area for an error phase and its close button calls onClose", () => {
    const onClose = vi.fn();
    render(
      <ImageSimilarityPanel
        compact={false}
        phase={{ kind: "error", message: "Image is larger than 15 MB." }}
        onFile={vi.fn()}
        onClose={onClose}
      />,
    );

    expect(screen.getByText("Find same artwork")).toBeTruthy();
    expect(screen.getByText("Image is larger than 15 MB.")).toBeTruthy();

    fireEvent.click(screen.getByTitle("Close"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
