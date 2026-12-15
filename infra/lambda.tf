# The Go API on Lambda (container image + Lambda Web Adapter) and its public Function URL.
# Created by hand on 2026-12-09, adopted here with import.

# Execution role: AWS made it when the function was created. Only read here, not managed,
# so Terraform knows its ARN but will never change or delete it.
data "aws_iam_role" "lambda_exec" {
  name = "wheresmymoney-api-role-yn4146an"
}

# --- Function ---

import {
  to = aws_lambda_function.api
  id = "wheresmymoney-api"
}

resource "aws_lambda_function" "api" {
  function_name = "wheresmymoney-api"
  package_type  = "Image"
  image_uri     = "${aws_ecr_repository.api.repository_url}:latest" # placeholder: see ignore_changes
  role          = data.aws_iam_role.lambda_exec.arn
  architectures = ["x86_64"]
  memory_size   = 512
  timeout       = 30

  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.api.name
  }

  lifecycle {
    ignore_changes = [
      # The deploy job (GitHub Actions) sets a new image on every merge; Terraform must not roll it back.
      image_uri,
      # Holds secrets (JWT_SECRET, DATABASE_URL, Google, Gemini, ORIGIN_SECRET). Kept out of the repo:
      # change them in the Lambda console / CLI. Note: they are still copied into the local
      # terraform.tfstate, which is why state must never be committed.
      environment,
    ]
  }
}

# --- Function URL: the HTTPS address Vercel's /api rewrite forwards to ---
# Deleting and recreating it gives a NEW url, which would break Vercel's rewrite.

import {
  to = aws_lambda_function_url.api
  id = "wheresmymoney-api"
}

resource "aws_lambda_function_url" "api" {
  function_name      = aws_lambda_function.api.function_name
  authorization_type = "NONE"     # public; the API checks X-Origin-Secret itself
  invoke_mode        = "BUFFERED" # whole response at once (no streaming)
}

# --- Resource-based policy: two statements that let anyone call the function through its URL ---
# (Lambda console: Configuration -> Permissions -> Resource-based policy statements)
# Any change to a permission replaces it (delete + add): check the plan before applying.

import {
  to = aws_lambda_permission.url_public
  id = "wheresmymoney-api/FunctionURLAllowPublicAccess" # <function name>/<statement id>
}

resource "aws_lambda_permission" "url_public" {
  statement_id           = "FunctionURLAllowPublicAccess"
  function_name          = aws_lambda_function.api.function_name
  action                 = "lambda:InvokeFunctionUrl"
  principal              = "*"
  function_url_auth_type = "NONE"
}

import {
  to = aws_lambda_permission.url_invoke
  id = "wheresmymoney-api/FunctionURLAllowInvokeAction"
}

resource "aws_lambda_permission" "url_invoke" {
  statement_id             = "FunctionURLAllowInvokeAction"
  function_name            = aws_lambda_function.api.function_name
  action                   = "lambda:InvokeFunction"
  principal                = "*"
  invoked_via_function_url = true
}
