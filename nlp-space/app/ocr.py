import cv2
import numpy as np
import pytesseract
from PIL import Image


def extract_text_from_image_bytes(image_bytes: bytes) -> str:
    """Preprocess an image with OpenCV (grayscale, denoise, threshold) and run Tesseract OCR."""
    np_arr = np.frombuffer(image_bytes, dtype=np.uint8)
    image = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Unable to decode image bytes. Ensure the file is a valid PNG/JPEG/WEBP image.")

    # 1. Grayscale
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)

    # Upscale small images for better OCR accuracy
    height, width = gray.shape
    if max(height, width) < 1200:
        scale = 1200 / max(height, width)
        gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)

    # 2. Denoise
    denoised = cv2.fastNlMeansDenoising(gray, h=10, templateWindowSize=7, searchWindowSize=21)

    # 3. Otsu thresholding
    _, thresh = cv2.threshold(denoised, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)

    pil_img = Image.fromarray(thresh)
    text = pytesseract.image_to_string(pil_img, config="--oem 3 --psm 6")
    return text.strip()
