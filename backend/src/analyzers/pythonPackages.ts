// What Python imports and package names have to do with each other: `import yaml` comes from
// PyYAML. Names that differ only in case, `-`, `_`, and `.` need no entry here.

/** Standard library modules (CPython 3.12 `sys.stdlib_module_names`, plus the ones 3.12 removed). */
export const PYTHON_STDLIB = new Set((
  'abc aifc antigravity argparse array ast asynchat asyncio asyncore atexit audioop base64 bdb binascii bisect builtins bz2 cProfile '
  + 'calendar cgi cgitb chunk cmath cmd code codecs codeop collections colorsys compileall concurrent configparser contextlib '
  + 'contextvars copy copyreg crypt csv ctypes curses dataclasses datetime dbm decimal difflib dis distutils doctest email encodings '
  + 'ensurepip enum errno faulthandler fcntl filecmp fileinput fnmatch fractions ftplib functools gc genericpath getopt getpass gettext '
  + 'glob graphlib grp gzip hashlib heapq hmac html http idlelib imaplib imghdr imp importlib inspect io ipaddress itertools json '
  + 'keyword lib2to3 linecache locale logging lzma mailbox mailcap marshal math mimetypes mmap modulefinder msilib msvcrt '
  + 'multiprocessing netrc nis nntplib nt ntpath nturl2path numbers opcode operator optparse os ossaudiodev pathlib pdb pickle '
  + 'pickletools pipes pkgutil platform plistlib poplib posix posixpath pprint profile pstats pty pwd py_compile pyclbr pydoc '
  + 'pydoc_data pyexpat queue quopri random re readline reprlib resource rlcompleter runpy sched secrets select selectors shelve shlex '
  + 'shutil signal site smtpd smtplib sndhdr socket socketserver spwd sqlite3 sre_compile sre_constants sre_parse ssl stat statistics '
  + 'string stringprep struct subprocess sunau symtable sys sysconfig syslog tabnanny tarfile telnetlib tempfile termios textwrap this '
  + 'threading time timeit tkinter token tokenize tomllib trace traceback tracemalloc tty turtle turtledemo types typing unicodedata '
  + 'unittest urllib uu uuid venv warnings wave weakref webbrowser winreg winsound wsgiref xdrlib xml xmlrpc zipapp zipfile zipimport '
  + 'zlib zoneinfo '
).trim().split(' '));

/** Import name → distributions that provide it. */
export const IMPORT_TO_DISTRIBUTIONS: Record<string, string[]> = {
  yaml: ['pyyaml'], PIL: ['pillow'], cv2: ['opencv-python', 'opencv-python-headless', 'opencv-contrib-python', 'opencv-contrib-python-headless'],
  bs4: ['beautifulsoup4'], sklearn: ['scikit-learn'], skimage: ['scikit-image'], dateutil: ['python-dateutil'], dotenv: ['python-dotenv'],
  jwt: ['pyjwt'], jose: ['python-jose'], magic: ['python-magic', 'python-magic-bin'], docx: ['python-docx'], pptx: ['python-pptx'],
  MySQLdb: ['mysqlclient'], psycopg2: ['psycopg2', 'psycopg2-binary'], psycopg: ['psycopg', 'psycopg-binary'], Crypto: ['pycryptodome', 'pycrypto'], Cryptodome: ['pycryptodomex'],
  OpenSSL: ['pyopenssl'], serial: ['pyserial'], usb: ['pyusb'], zmq: ['pyzmq'], github: ['pygithub'], gitlab: ['python-gitlab'], git: ['gitpython'],
  slugify: ['python-slugify', 'unicode-slugify'], telegram: ['python-telegram-bot'], discord: ['discord-py', 'py-cord'], attr: ['attrs'], attrs: ['attrs'],
  googleapiclient: ['google-api-python-client'], grpc: ['grpcio'], grpc_tools: ['grpcio-tools'], rest_framework: ['djangorestframework'], corsheaders: ['django-cors-headers'],
  environ: ['django-environ'], debug_toolbar: ['django-debug-toolbar'], django_filters: ['django-filter'], storages: ['django-storages'], crispy_forms: ['django-crispy-forms'],
  allauth: ['django-allauth'], oauth2_provider: ['django-oauth-toolkit'], import_export: ['django-import-export'], rest_framework_simplejwt: ['djangorestframework-simplejwt'],
  multipart: ['python-multipart'], socketio: ['python-socketio'], engineio: ['python-engineio'], ldap: ['python-ldap'], pkg_resources: ['setuptools'],
  win32api: ['pywin32'], win32con: ['pywin32'], win32gui: ['pywin32'], pythoncom: ['pywin32'], wx: ['wxpython'], gi: ['pygobject'], cairo: ['pycairo'], fitz: ['pymupdf'],
  faiss: ['faiss-cpu', 'faiss-gpu'], nacl: ['pynacl'], mpl_toolkits: ['matplotlib'], pylab: ['matplotlib'], pythonjsonlogger: ['python-json-logger'],
  kafka: ['kafka-python', 'kafka-python-ng'], markdown_it: ['markdown-it-py'], pygments: ['pygments'], speech_recognition: ['speechrecognition'], nio: ['matrix-nio'],
  levenshtein: ['python-levenshtein', 'levenshtein'], Levenshtein: ['python-levenshtein', 'levenshtein'], tls_client: ['tls-client'], flask_sqlalchemy: ['flask-sqlalchemy'],
  websocket: ['websocket-client'], prometheus_client: ['prometheus-client'], tomllib: ['tomli'], typing_extensions: ['typing-extensions'], dns: ['dnspython'],
  ruamel: ['ruamel-yaml'], barcode: ['python-barcode'], pywintypes: ['pywin32'], Xlib: ['python-xlib'], OpenGL: ['pyopengl'], tensorflow: ['tensorflow', 'tensorflow-cpu', 'tensorflow-macos', 'tensorflow-gpu'],
  starlette: ['starlette', 'fastapi'], werkzeug: ['werkzeug', 'flask'], jinja2: ['jinja2', 'flask'], markupsafe: ['markupsafe', 'jinja2'], itsdangerous: ['itsdangerous', 'flask'], click: ['click', 'typer', 'flask'],
  botocore: ['botocore', 'boto3'], numpy: ['numpy', 'pandas', 'scipy'], pydantic_core: ['pydantic-core', 'pydantic'], asgiref: ['asgiref', 'django'], wagtail: ['wagtail'], modelcluster: ['django-modelcluster', 'wagtail'],
};

/** Distributions that do their work without being imported: servers, drivers, stubs, and plugins. */
export const NOT_IMPORTED_RE = /^(?:python|pip|setuptools(?:-scm)?|wheel|tzdata|certifi|gunicorn|uvicorn|uvicorn-worker|hypercorn|daphne|waitress|uwsgi|honcho|supervisor|newrelic|ddtrace|watchfiles|uvloop|httptools|psycopg.*|mysqlclient|pymysql|asyncpg|aiosqlite|cx-oracle|oracledb|mssql-django|django-redis|hiredis|email-validator|python-multipart|argon2-cffi|bcrypt|brotli.*|cryptography|pillow|lxml|html5lib|pywin32|colorama|greenlet|alembic|ipython|ipdb|jupyter.*|notebook|types-.*|.*-stubs|pytest.*|flake8.*|mypy.*|pylint.*|sphinx.*|mkdocs.*|opentelemetry-.*|black|ruff|isort|coverage|tox|nox|pre-commit|twine|build|hatchling|poetry.*|typing-extensions|importlib-.*|dataclasses|backports.*|nvidia-.*|django-stubs.*|whitenoise|protobuf|aiofiles|orjson|ujson|h2|socksio|pysocks)$/;
