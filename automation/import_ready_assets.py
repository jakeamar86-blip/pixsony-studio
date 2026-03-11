"""
UE5 Headless Asset Importer for Meshy Orchestrator

This script runs inside Unreal Engine Python environment to:
1. Query the worker status API for a completed task
2. Download the rigged model
3. Import it into the UE5 project

Usage:
1. Set environment variables:
   - TASK_ID: The Meshy task ID to import
   - WORKER_STATUS: Worker status URL (default: http://localhost:8787/status)
   
2. Run via UE5 headless:
   UnrealEditor-Cmd.exe "Project.uproject" -run=pythonscript -script="path/to/import_ready_assets.py"
"""

import unreal
import json
import urllib.request
import tempfile
import os
import sys

# Configuration from environment
TASK_ID = os.environ.get("TASK_ID", "")
WORKER_STATUS = os.environ.get("WORKER_STATUS", "http://localhost:8787/status")
WORKER_DOWNLOAD = os.environ.get("WORKER_DOWNLOAD", "http://localhost:8787/download")
IMPORT_PATH = os.environ.get("IMPORT_PATH", "/Game/Characters/Imported")

def log_info(message: str):
    """Log info message to UE5 console"""
    unreal.log(f"[MeshyImporter] {message}")

def log_error(message: str):
    """Log error message to UE5 console"""
    unreal.log_error(f"[MeshyImporter] {message}")

def log_warning(message: str):
    """Log warning message to UE5 console"""
    unreal.log_warning(f"[MeshyImporter] {message}")

def get_task_status(task_id: str) -> dict:
    """Query worker for task status"""
    url = f"{WORKER_STATUS}?task_id={task_id}"
    log_info(f"Checking status: {url}")
    
    try:
        response = urllib.request.urlopen(url, timeout=30)
        data = response.read().decode('utf-8')
        return json.loads(data)
    except Exception as e:
        log_error(f"Failed to get status: {e}")
        return {}

def download_model(task_id: str, info: dict) -> str:
    """Download the model to a temporary file"""
    # Prefer R2 download endpoint, fall back to Meshy URL
    if info.get("r2_key"):
        download_url = f"{WORKER_DOWNLOAD}?task_id={task_id}"
    else:
        download_url = info.get("download_url") or info.get("signed_download_url")
    
    if not download_url:
        raise ValueError("No download URL available")
    
    log_info(f"Downloading from: {download_url}")
    
    # Determine file extension
    ext = "glb"
    if download_url.endswith(".fbx"):
        ext = "fbx"
    elif download_url.endswith(".obj"):
        ext = "obj"
    
    # Download to temp file
    tmp_path = os.path.join(tempfile.gettempdir(), f"{task_id}.{ext}")
    urllib.request.urlretrieve(download_url, tmp_path)
    
    log_info(f"Downloaded to: {tmp_path}")
    return tmp_path

def import_to_unreal(file_path: str, task_id: str):
    """Import the model into Unreal Engine"""
    # Create import task
    import_task = unreal.AssetImportTask()
    import_task.filename = file_path
    import_task.destination_path = IMPORT_PATH
    import_task.destination_name = task_id
    import_task.replace_existing = True
    import_task.automated = True
    import_task.save = True
    
    # Configure import options based on file type
    if file_path.endswith(".fbx"):
        fbx_options = unreal.FbxImportUI()
        fbx_options.import_mesh = True
        fbx_options.import_textures = True
        fbx_options.import_materials = True
        fbx_options.import_as_skeletal = True  # Import as skeletal mesh for rigged models
        fbx_options.skeletal_mesh_import_data.import_morph_targets = True
        import_task.options = fbx_options
    
    # Execute import
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    asset_tools.import_asset_tasks([import_task])
    
    # Check result
    imported_path = f"{IMPORT_PATH}/{task_id}"
    log_info(f"Imported to: {imported_path}")
    
    return imported_path

def main():
    """Main entry point"""
    if not TASK_ID:
        log_error("TASK_ID environment variable is required")
        sys.exit(1)
    
    log_info(f"Starting import for task: {TASK_ID}")
    
    # Get task status
    info = get_task_status(TASK_ID)
    
    if not info:
        log_error("Failed to retrieve task information")
        sys.exit(1)
    
    status = info.get("status", "unknown")
    log_info(f"Task status: {status}")
    
    if status != "completed":
        log_warning(f"Task {TASK_ID} is not ready (status={status})")
        if status == "failed":
            error_msg = info.get("error_message", "Unknown error")
            log_error(f"Task failed: {error_msg}")
            sys.exit(1)
        sys.exit(0)  # Exit gracefully if not ready yet
    
    # Download the model
    try:
        model_path = download_model(TASK_ID, info)
    except Exception as e:
        log_error(f"Download failed: {e}")
        sys.exit(1)
    
    # Import into Unreal
    try:
        imported_path = import_to_unreal(model_path, TASK_ID)
        log_info(f"Successfully imported: {imported_path}")
    except Exception as e:
        log_error(f"Import failed: {e}")
        sys.exit(1)
    finally:
        # Cleanup temp file
        if os.path.exists(model_path):
            os.remove(model_path)
            log_info(f"Cleaned up temp file: {model_path}")
    
    log_info("Import completed successfully!")

# Run main
if __name__ == "__main__":
    main()
else:
    # When run via -run=pythonscript, __name__ is not __main__
    main()
