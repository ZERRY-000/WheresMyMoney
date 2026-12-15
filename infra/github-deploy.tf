# Lets the GitHub Actions deploy job (environment `production`) act in AWS without a stored key:
# GitHub signs a short-lived OIDC token, AWS trusts it, and the job assumes the role below.
# Created by hand on 2026-12-09, adopted here with import.

# Read-only lookups: who we are logged in as and which region, so no account id is written in the repo.
data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

locals {
  account_id = data.aws_caller_identity.current.account_id
  region     = data.aws_region.current.region
}

# --- OIDC provider: AWS trusts tokens signed by GitHub Actions ---

import {
  to = aws_iam_openid_connect_provider.github
  id = "arn:aws:iam::${local.account_id}:oidc-provider/token.actions.githubusercontent.com"
}

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

# --- Role the deploy job assumes ---

import {
  to = aws_iam_role.github_deploy
  id = "wheresmymoney-github-deploy"
}

resource "aws_iam_role" "github_deploy" {
  name = "wheresmymoney-github-deploy"

  # Trust policy: WHO may assume the role. Only this repo's `production` environment.
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
          "token.actions.githubusercontent.com:sub" = "repo:ZERRY-000@36496340/WheresMyMoney@1418347078:environment:production"
        }
      }
    }]
  })
}

# --- Inline policy: WHAT the role may do once assumed ---

import {
  to = aws_iam_role_policy.deploy_api
  id = "wheresmymoney-github-deploy:deploy-api" # <role name>:<policy name>
}

resource "aws_iam_role_policy" "deploy_api" {
  name = "deploy-api"
  role = aws_iam_role.github_deploy.name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "EcrLogin"
        Effect   = "Allow"
        Action   = "ecr:GetAuthorizationToken"
        Resource = "*"
      },
      {
        Sid    = "EcrPushImage"
        Effect = "Allow"
        Action = [
          "ecr:BatchCheckLayerAvailability",
          "ecr:InitiateLayerUpload",
          "ecr:UploadLayerPart",
          "ecr:CompleteLayerUpload",
          "ecr:PutImage",
          "ecr:BatchGetImage",
          "ecr:GetDownloadUrlForLayer",
          "ecr:DescribeImages",
        ]
        Resource = aws_ecr_repository.api.arn
      },
      {
        Sid    = "LambdaDeploy"
        Effect = "Allow"
        Action = [
          "lambda:UpdateFunctionCode",
          "lambda:GetFunction",
          "lambda:GetFunctionConfiguration",
        ]
        # the Lambda isn't in Terraform yet, so its ARN is built by hand
        Resource = "arn:aws:lambda:${local.region}:${local.account_id}:function:wheresmymoney-api"
      },
      {
        Sid      = "ReadMigrateUrl"
        Effect   = "Allow"
        Action   = "ssm:GetParameter"
        Resource = "arn:aws:ssm:${local.region}:${local.account_id}:parameter/wheresmymoney/prod/database-url-direct"
      },
    ]
  })
}
