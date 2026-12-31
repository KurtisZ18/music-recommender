# Kin

Discover songs through related artists and genres. React + Django, with personal ratings saved in your browser.
https://kurtisz18.github.io/music-recommender/
## Local setup

Requires Node 24 and Python 3.11+. Copy `.env.example` to `.env` if it doesn't exist.

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python manage.py runserver
```

In another terminal: `npm ci` then `npm start`. Open `http://localhost:3100`.
