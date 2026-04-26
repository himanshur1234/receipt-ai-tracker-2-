from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Body
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
import os
import tempfile
import uuid

# Import from core
from core.processor import extract_text_from_image, parse_with_ollama, sanitize_date
from core.memory import init_dbs, save_receipt_data, get_all_receipts, get_current_month_total, get_total_spend, reset_dbs, convert_to_inr
from core.agent import build_agent, run_agent

app = FastAPI(title="AI Expense Tracker API")

# Setup CORS just in case, though serving static from same origin
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize databases and global agent
init_dbs()
try:
    agent = build_agent()
except Exception as e:
    print(f"Agent init failed: {e}")
    agent = None

@app.post("/api/upload")
async def upload_receipt(file: UploadFile = File(...)):
    if not file.filename:
        raise HTTPException(status_code=400, detail="No file selected")
    
    # Save temp file
    ext = os.path.splitext(file.filename)[1]
    tmp_path = os.path.join(tempfile.gettempdir(), f"receipt_{uuid.uuid4().hex}{ext}")
    
    with open(tmp_path, "wb") as f:
        f.write(await file.read())
        
    raw_text = extract_text_from_image(tmp_path)
    if not raw_text:
        return {"success": False, "error": "No text found in image.", "raw_text": ""}
        
    structured_data = parse_with_ollama(raw_text)
    if not structured_data:
        return {"success": False, "error": "Failed to parse data from image. Ensure Ollama is running.", "raw_text": raw_text}
        
    return {
        "success": True,
        "raw_text": raw_text,
        "data": structured_data
    }

@app.post("/api/receipts")
async def save_receipt(payload: dict = Body(...)):
    raw_text = payload.get("raw_text", "")
    data = payload.get("data", {})
    
    if not data:
        raise HTTPException(status_code=400, detail="Missing data")
        
    # Final sanitization
    final_date = sanitize_date(data.get("date"))
    final_data = {
        "merchant": data.get("merchant", "Unknown"),
        "date": final_date,
        "total": float(data.get("total", 0.0)),
        "currency": data.get("currency", "INR"),
        "category": data.get("category", "Other")
    }
    
    save_receipt_data(raw_text, final_data)
    return {"success": True, "message": f"Saved to {final_date}!"}

@app.get("/api/receipts")
async def get_receipts():
    df = get_all_receipts()
    if df.empty:
        return []
    df = df.sort_values(by="date", ascending=False)
    return df.to_dict(orient="records")

@app.get("/api/insights")
async def get_insights():
    month_total = get_current_month_total()
    all_time_total = get_total_spend()
    
    df = get_all_receipts()
    category_split = {}
    if not df.empty:
        df["total_inr"] = df.apply(lambda row: convert_to_inr(row["total"], row["currency"]), axis=1)
        grouped = df.groupby("category")["total_inr"].sum().astype(float).to_dict()
        category_split = grouped
        
    return {
        "month_total": month_total,
        "all_time_total": all_time_total,
        "category_split": category_split
    }

@app.post("/api/chat")
async def chat_with_agent(payload: dict = Body(...)):
    user_message = payload.get("message")
    history = payload.get("history", [])
    
    if not agent:
        return {"response": "Agent is currently unavailable. Please check backend logs."}
        
    response = run_agent(agent, user_message, history)
    return {"response": response}

@app.post("/api/reset")
async def reset_database():
    reset_dbs()
    return {"success": True, "message": "Database wiped."}

# Serve static files for the frontend UI
os.makedirs("static", exist_ok=True)
app.mount("/", StaticFiles(directory="static", html=True), name="static")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
