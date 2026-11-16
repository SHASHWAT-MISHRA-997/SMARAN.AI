import datetime
from sqlalchemy import Column, Integer, String, Boolean, DateTime, ForeignKey, Text, Float
from sqlalchemy.orm import relationship
from app.database import Base

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String, unique=True, index=True, nullable=False)
    email = Column(String, unique=True, index=True, nullable=True)
    email_verified = Column(Boolean, default=False, nullable=False)
    password_hash = Column(String, nullable=True)
    role = Column(String, default="user", nullable=False)
    is_approved = Column(Boolean, default=False, nullable=False)
    device_fingerprint = Column(String, nullable=True)
    last_login = Column(DateTime, nullable=True)
    failed_login_attempts = Column(Integer, default=0, nullable=False)
    locked_until = Column(DateTime, nullable=True)
    session_token = Column(String, unique=True, index=True, nullable=True)
    session_expires = Column(DateTime, nullable=True)
    verification_token = Column(String, nullable=True)
    reset_token = Column(String, nullable=True)
    reset_token_expires = Column(DateTime, nullable=True)
    # JSON: [{"question": "...", "answer_hash": "..."}]. The answers are
    # hashed exactly like a password, so this column is worth nothing to
    # anyone who reads the database.
    security_questions = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.now, nullable=False)

    # Relationships
    sessions = relationship("ChatSession", back_populates="user", cascade="all, delete-orphan")
    audit_logs = relationship("AuditLog", back_populates="user")
    memories = relationship("UserMemory", back_populates="user", cascade="all, delete-orphan")
    collections = relationship("Collection", back_populates="user", cascade="all, delete-orphan")
    documents = relationship("Document", back_populates="user", cascade="all, delete-orphan")
    chunks = relationship("DocumentChunk", back_populates="user", cascade="all, delete-orphan")


class UserSession(Base):
    """One signed-in device. An account used to hold a single session token,
    so signing in on the phone silently signed the PC window out of every
    protected action (delete, link a phone, save a key). See app/sessions.py."""
    __tablename__ = "user_sessions"

    token = Column(String, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    expires = Column(DateTime, nullable=False)
    created = Column(DateTime, default=datetime.datetime.now)


class Collection(Base):
    __tablename__ = "collections"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, index=True, nullable=False)
    description = Column(String, nullable=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.now, nullable=False)

    # Relationships
    user = relationship("User", back_populates="collections")
    documents = relationship("Document", back_populates="collection", cascade="all, delete-orphan")
    chunks = relationship("DocumentChunk", back_populates="collection", cascade="all, delete-orphan")

class Document(Base):
    __tablename__ = "documents"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    collection_id = Column(Integer, ForeignKey("collections.id"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    file_path = Column(String, nullable=False)
    file_type = Column(String, nullable=False)
    file_size = Column(Integer, nullable=False)
    session_id = Column(String, ForeignKey("chat_sessions.id"), nullable=True)
    uploaded_at = Column(DateTime, default=datetime.datetime.now, nullable=False)

    # Relationships
    user = relationship("User", back_populates="documents")
    collection = relationship("Collection", back_populates="documents")
    chunks = relationship("DocumentChunk", back_populates="document", cascade="all, delete-orphan")

class DocumentChunk(Base):
    __tablename__ = "document_chunks"

    id = Column(Integer, primary_key=True, index=True)
    document_id = Column(Integer, ForeignKey("documents.id"), nullable=False)
    collection_id = Column(Integer, ForeignKey("collections.id"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    text = Column(Text, nullable=False)
    chunk_index = Column(Integer, nullable=False)

    # Relationships
    user = relationship("User", back_populates="chunks")
    document = relationship("Document", back_populates="chunks")
    collection = relationship("Collection", back_populates="chunks")

class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    username = Column(String, nullable=False)
    prompt = Column(Text, nullable=False)
    response = Column(Text, nullable=False)
    model_used = Column(String, nullable=False)
    response_time_ms = Column(Float, nullable=True)
    timestamp = Column(DateTime, default=datetime.datetime.now, nullable=False)

    # Relationships
    user = relationship("User", back_populates="audit_logs")

class CodingTask(Base):
    """Coding-only snapshots shared by desktop and editor clients."""
    __tablename__ = "coding_tasks"

    id = Column(String, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    project_id = Column(String, nullable=False, index=True)
    title = Column(String, nullable=False)
    revision = Column(Integer, nullable=False, default=1)
    payload = Column(Text, nullable=False)
    archived = Column(Boolean, nullable=False, default=False)
    deleted = Column(Boolean, nullable=False, default=False)
    updated_at = Column(DateTime, nullable=False, default=datetime.datetime.now)


class ChatSession(Base):
    __tablename__ = "chat_sessions"

    id = Column(String, primary_key=True, index=True)  # UUID stored as string
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    title = Column(String, nullable=False)
    section = Column(String, default="chat", nullable=False, index=True)  # 'chat' or 'code'
    created_at = Column(DateTime, default=datetime.datetime.now, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.now, nullable=False)

    # Relationships
    user = relationship("User", back_populates="sessions")
    messages = relationship("ChatMessage", back_populates="session", cascade="all, delete-orphan")

class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(String, ForeignKey("chat_sessions.id"), nullable=False)
    role = Column(String, nullable=False)  # "user" or "assistant"
    content = Column(Text, nullable=False)
    references = Column(Text, nullable=True)  # JSON-serialized array of source references
    response_time_ms = Column(Float, nullable=True)
    model_used = Column(String, nullable=True)
    # JSON: tokens, speed, first-token time, how each was measured, and the
    # routing decision - so a reply read back later still says how it went.
    metrics = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.now, nullable=False)

    # Relationships
    session = relationship("ChatSession", back_populates="messages")

class UserMemory(Base):
    """Persistent long-term memory facts extracted from conversations, stored per user.
    Survives across all sessions, refreshes, and chat history deletions."""
    __tablename__ = "user_memory"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    fact = Column(Text, nullable=False)           # The extracted memory fact
    # Which part of the person this fact describes, so the memory can be
    # browsed by topic rather than as one long undifferentiated list.
    category = Column(String, nullable=True, default="durable_record")
    source_session_id = Column(String, nullable=True)  # Which session it came from
    # Which uploaded documents this fact came out of, as a JSON list of ids.
    #
    # Without it, deleting a document removed the file and its vectors and left
    # everything the app had already learned from it still answering. A
    # confidential file could be deleted, reported "deleted successfully", and
    # go on being quoted from memory in a brand new chat - measured, not
    # theorised.
    #
    # A list rather than one id, because retrieval draws chunks from the whole
    # collection: a turn is normally grounded in several files at once. The
    # first attempt here stored a single id and only when exactly one document
    # was involved, which in any real collection is almost never - so nothing
    # was ever attributed and the leak stayed open.
    #
    # Null for the ordinary case of a fact that came out of conversation and
    # belongs to no file at all.
    source_document_ids = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.now, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.now, nullable=False)
    # Relationships
    user = relationship("User", back_populates="memories")

class PairedDevice(Base):
    """A phone or tablet linked to this desktop by scanning its QR code.

    The token is the device's only credential: it is generated when the QR is
    shown and handed over once, so it never travels except on the local
    network during pairing.
    """
    __tablename__ = "paired_devices"

    id = Column(String, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    name = Column(String, nullable=False)
    kind = Column(String, default="phone", nullable=False)  # phone | tablet | desktop
    token = Column(String, unique=True, index=True, nullable=False)
    last_seen = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.now, nullable=False)

    user = relationship("User")


class CustomPlugin(Base):
    """User-defined custom plugins, skills, and MCP connectors."""
    __tablename__ = "custom_plugins"

    id = Column(String, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    name = Column(String, nullable=False)
    type = Column(String, nullable=False)  # "plugin", "skill", "connector", "mcp"
    url = Column(String, nullable=False)   # Git URL or MCP server endpoint
    description = Column(Text, nullable=True)
    config = Column(Text, nullable=True)   # JSON-serialized custom configuration/headers
    enabled = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.now, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.now, nullable=False)

    # Relationships
    user = relationship("User")


class SharedConversation(Base):
    """An immutable public snapshot of selected conversation messages.

    Contains only sanitized role/content pairs. No credentials, tokens,
    hidden system prompts, internal tool traces, or personal account identifiers.
    Can be revoked by the creator using the secret revocation_token.
    """
    __tablename__ = "shared_conversations"

    id = Column(String, primary_key=True, index=True)  # opaque unguessable token
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    title = Column(String, nullable=False, default="Conversation")
    snapshot_json = Column(Text, nullable=False)  # JSON array of [{role: "user"|"assistant", content: "..."}]
    revocation_token = Column(String, nullable=False, index=True)
    is_revoked = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.now, nullable=False)
    views = Column(Integer, default=0, nullable=False)

    user = relationship("User")
