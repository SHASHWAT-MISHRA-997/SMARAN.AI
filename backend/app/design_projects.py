"""Durable, account-scoped Design library with optimistic concurrency."""
from contextlib import contextmanager
from pathlib import Path
import sqlite3
import time
import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from app.companion import get_current_user_dep
from app.config import settings

router=APIRouter(prefix='/api/design/projects',tags=['design'])

@contextmanager
def database():
    root=Path(settings.DATA_DIR);root.mkdir(parents=True,exist_ok=True)
    db=sqlite3.connect(root/'design_projects.sqlite3',timeout=10)
    db.row_factory=sqlite3.Row
    try:
        db.execute('PRAGMA secure_delete=ON')
        db.execute('''CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY, owner INTEGER NOT NULL, name TEXT NOT NULL,
          prompt TEXT NOT NULL, content TEXT NOT NULL, system TEXT NOT NULL,
          code_mode INTEGER NOT NULL, state TEXT NOT NULL,
          created REAL NOT NULL, updated REAL NOT NULL, version INTEGER NOT NULL)''')
        db.execute('CREATE INDEX IF NOT EXISTS project_owner_updated ON projects(owner,updated)')
        yield db
        db.commit()
    finally:db.close()

class Project(BaseModel):
    name: str=Field('',max_length=160)
    prompt: str=Field('',max_length=50000)
    content: str=Field('',max_length=2_000_000)
    system: str=Field('',max_length=80)
    code_mode: bool=False
    state: str=Field('draft',pattern='^(draft|generating|ready|stopped)$')
    version: int=Field(1,ge=1)

class Rename(BaseModel):
    name: str=Field(...,min_length=1,max_length=160)

def owned(db,ident,owner):
    row=db.execute('SELECT * FROM projects WHERE id=? AND owner=?',(ident,int(owner))).fetchone()
    if not row:raise HTTPException(404,'No such design in this account.')
    return row

def public(row,full=False):
    result={key:row[key] for key in ('id','name','system','code_mode','state','created','updated','version')}
    result['prompt']=row['prompt'] if full else row['prompt'][:280]
    result['bytes']=len(row['content'].encode('utf-8')) if 'content' in row.keys() else row['bytes']
    if full:result['content']=row['content']
    return result

@router.get('')
def listing(user=Depends(get_current_user_dep)):
    with database() as db:
        rows=db.execute('''SELECT id,name,substr(prompt,1,280) AS prompt,system,code_mode,state,created,updated,version,
                           length(CAST(content AS BLOB)) AS bytes FROM projects WHERE owner=? ORDER BY updated DESC''',(int(user.id),)).fetchall()
        return {'projects':[public(row) for row in rows]}

@router.post('')
def create(body:Project,user=Depends(get_current_user_dep)):
    ident=uuid.uuid4().hex;now=time.time()
    name=body.name.strip() or body.prompt.strip()[:80] or 'Untitled design'
    with database() as db:
        db.execute('INSERT INTO projects VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            (ident,int(user.id),name,body.prompt,body.content,body.system,int(body.code_mode),body.state,now,now,1))
        return public(owned(db,ident,user.id),True)

@router.get('/{ident}')
def open_project(ident:str,user=Depends(get_current_user_dep)):
    with database() as db:return public(owned(db,ident,user.id),True)

@router.put('/{ident}')
def save(ident:str,body:Project,user=Depends(get_current_user_dep)):
    with database() as db:
        if not db.execute('SELECT id FROM projects WHERE id=? AND owner=?',(ident,int(user.id))).fetchone():
            raise HTTPException(404,'No such design in this account.')
        cursor=db.execute('''UPDATE projects SET prompt=?,content=?,system=?,code_mode=?,state=?,updated=?,version=version+1
                         WHERE id=? AND owner=? AND version=?''',
                         (body.prompt,body.content,body.system,int(body.code_mode),body.state,time.time(),ident,int(user.id),body.version))
        if cursor.rowcount!=1:raise HTTPException(409,'This design changed in another window. Reopen it before editing.')
        return public(owned(db,ident,user.id),True)

@router.patch('/{ident}')
def rename(ident:str,body:Rename,user=Depends(get_current_user_dep)):
    if not body.name.strip():raise HTTPException(400,'Enter a project name.')
    with database() as db:
        owned(db,ident,user.id)
        db.execute('UPDATE projects SET name=?,updated=? WHERE id=? AND owner=?',(body.name.strip(),time.time(),ident,int(user.id)))
        return public(owned(db,ident,user.id))

@router.delete('/{ident}')
def delete(ident:str,user=Depends(get_current_user_dep)):
    with database() as db:
        owned(db,ident,user.id)
        db.execute('DELETE FROM projects WHERE id=? AND owner=?',(ident,int(user.id)))
    return {'deleted':True}
