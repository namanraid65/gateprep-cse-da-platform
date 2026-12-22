"""
Standalone training & semantic index build script for GATEPrep AI/ML Service.
Run: python train_models.py [--no-mongo] [--tfidf-only]
"""
import argparse
import json

from app.ml_predictor import train_and_save_models
from app.rag_engine import build_rag_index


def main() -> None:
    parser = argparse.ArgumentParser(description="Train GATEPrep ML models and build RAG index")
    parser.add_argument("--no-mongo", action="store_true", help="Skip reading historical attempts from MongoDB")
    parser.add_argument("--tfidf-only", action="store_true", help="Build TF-IDF index instead of Sentence-Transformers")
    args = parser.parse_args()

    print("[1/2] Training Logistic Regression (baseline) + Random Forest...")
    report = train_and_save_models(include_mongo=not args.no_mongo)
    print(json.dumps(report, indent=2))

    print("\n[2/2] Building RAG semantic index over GATE CSE questions & study notes...")
    rag_stats = build_rag_index(force_tfidf=args.tfidf_only)
    print(json.dumps(rag_stats, indent=2))


if __name__ == "__main__":
    main()
